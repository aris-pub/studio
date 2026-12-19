"""A source update through PUT /files/{id} must survive the live-editing state.

files.ydoc_state is the authoritative CRDT state: a room load restores it with
apply_update and every save writes it back together with files.source. A PUT
that changed only files.source was therefore undone in two ways:

1. No backend client running: the next room load restored the old ydoc_state,
   and the next save wrote the old text back into files.source.
2. A backend client running: its in-memory doc still held the old text, and its
   next save wrote that over the PUT. Open editors never saw the new text.

These tests drive the real route, the real YDocClient load and save code, and a
real test database.
"""

import asyncio
import json

import pytest
from pycrdt import Doc, Text, create_sync_message, handle_sync_message
from sqlalchemy import text as sql_text
from sqlalchemy.ext.asyncio import async_sessionmaker
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from aris.collaboration import manager as manager_module
from aris.collaboration import yjs_client
from aris.collaboration.manager import CollaborationManager
from aris.collaboration.yjs_client import YDocClient, replace_text


OLD = "# Title\n\nOld paragraph with é and 😀.\n\nShared ending.\n"
NEW = "# Title\n\nNew paragraph with ü and 🎉.\n\nShared ending.\n"


@pytest.fixture
def collab_db(monkeypatch, test_engine, db_session):
    """Point the YDocClient's own sessions at the test database."""
    monkeypatch.setattr(
        yjs_client, "CollabSession", async_sessionmaker(test_engine, expire_on_commit=False)
    )


@pytest.fixture
def fresh_manager(monkeypatch):
    manager = CollaborationManager()
    monkeypatch.setattr(manager_module, "_collaboration_manager", manager)
    return manager


async def _create_file(client, headers, source):
    response = await client.post(
        "/files", headers=headers, json={"title": "T", "abstract": "A", "source": source}
    )
    assert response.status_code == 200, response.text
    return response.json()["id"]


async def _row(db_session, file_id):
    result = await db_session.execute(
        sql_text("SELECT source, ydoc_state FROM files WHERE id = :id"), {"id": file_id}
    )
    row = result.fetchone()
    await db_session.commit()
    return row[0], row[1]


async def _load_like_a_room(file_id):
    """Restore the doc the way a backend client does when it joins an empty room."""
    client = YDocClient(file_id=file_id, websocket_url="ws://unused")
    client.doc = Doc()
    client.text = client.doc.get("text", type=Text)
    await client._load_from_db()
    return client


def _doc_text(doc):
    return str(doc.get("text", type=Text))


async def test_put_source_survives_the_next_room_load(
    client, authenticated_user, collab_db, fresh_manager, db_session
):
    headers = {"Authorization": f"Bearer {authenticated_user['token']}"}
    file_id = await _create_file(client, headers, OLD)

    # The file was opened once: the first load seeds ydoc_state from source.
    await _load_like_a_room(file_id)
    _, state_before_put = await _row(db_session, file_id)
    assert state_before_put is not None

    response = await client.put(f"/files/{file_id}", headers=headers, json={"source": NEW})
    assert response.status_code == 200
    assert response.json()["source"] == NEW

    reopened = await _load_like_a_room(file_id)
    assert str(reopened.text) == NEW, "the room load restored the text from before the PUT"

    # Every save after the reopen writes the doc back to files.source.
    await reopened._save_to_db(force=True)
    source, _ = await _row(db_session, file_id)
    assert source == NEW


async def test_put_source_does_not_duplicate_text_in_a_peer_with_the_old_state(
    client, authenticated_user, collab_db, fresh_manager, db_session
):
    """An editor that still holds the pre-PUT doc merges with the restored doc.

    If the PUT were applied by typing the new text into a fresh doc, the two
    docs would hold unrelated copies and the merge would duplicate the text.
    """
    headers = {"Authorization": f"Bearer {authenticated_user['token']}"}
    file_id = await _create_file(client, headers, OLD)
    await _load_like_a_room(file_id)
    _, state_before_put = await _row(db_session, file_id)

    peer = Doc()
    peer.get("text", type=Text)
    peer.apply_update(bytes(state_before_put))

    response = await client.put(f"/files/{file_id}", headers=headers, json={"source": NEW})
    assert response.status_code == 200

    reopened = await _load_like_a_room(file_id)
    reopened.doc.apply_update(peer.get_update(reopened.doc.get_state()))
    peer.apply_update(reopened.doc.get_update(peer.get_state()))

    assert str(reopened.text) == NEW
    assert _doc_text(peer) == NEW


async def test_put_source_without_earlier_collaboration_is_seeded_once(
    client, authenticated_user, collab_db, fresh_manager, db_session
):
    headers = {"Authorization": f"Bearer {authenticated_user['token']}"}
    file_id = await _create_file(client, headers, OLD)

    response = await client.put(f"/files/{file_id}", headers=headers, json={"source": NEW})
    assert response.status_code == 200

    _, state = await _row(db_session, file_id)
    assert state is None
    reopened = await _load_like_a_room(file_id)
    assert str(reopened.text) == NEW


def _room_server(room_doc):
    """A y-websocket room that holds room_doc, standing in for an open editor.

    Handles the auth ack and the sync handshake, then applies every update the
    backend client sends, as the multi-player relay and the editor would.
    """

    async def handler(websocket):
        auth_raw = await websocket.recv()
        auth_msg = json.loads(auth_raw if isinstance(auth_raw, str) else auth_raw.decode())
        assert auth_msg.get("type") == "auth"
        await websocket.send(json.dumps({"type": "auth_ok"}))

        raw = await websocket.recv()
        reply = handle_sync_message(raw[1:], room_doc)
        if reply:
            await websocket.send(reply)
        await websocket.send(create_sync_message(room_doc))

        try:
            async for msg in websocket:
                if msg and msg[0] == 0:
                    r = handle_sync_message(msg[1:], room_doc)
                    if r:
                        await websocket.send(r)
        except ConnectionClosed:
            pass

    return handler


async def _wait_for(predicate, timeout=3.0):
    deadline = asyncio.get_running_loop().time() + timeout
    while not predicate():
        if asyncio.get_running_loop().time() > deadline:
            return False
        await asyncio.sleep(0.02)
    return True


async def test_put_source_reaches_an_open_room_and_survives_its_saves(
    client, authenticated_user, collab_db, fresh_manager, db_session, monkeypatch
):
    monkeypatch.setenv("YJS_READY_TIMEOUT_SECS", "5")
    headers = {"Authorization": f"Bearer {authenticated_user['token']}"}
    file_id = await _create_file(client, headers, OLD)
    await _load_like_a_room(file_id)
    _, state_before_put = await _row(db_session, file_id)

    # The open editor holds the same doc that was saved to ydoc_state.
    room_doc = Doc()
    room_doc.get("text", type=Text)
    room_doc.apply_update(bytes(state_before_put))

    async with serve(_room_server(room_doc), "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        fresh_manager.websocket_base_url = f"ws://127.0.0.1:{port}"
        try:
            assert await fresh_manager.start_client(file_id) is True

            response = await client.put(
                f"/files/{file_id}", headers=headers, json={"source": NEW}
            )
            assert response.status_code == 200
            assert response.json()["source"] == NEW

            reached = await _wait_for(lambda: _doc_text(room_doc) == NEW)
            assert reached, f"the open editor still shows {_doc_text(room_doc)!r}"
        finally:
            # Shutdown forces a final save of the client's in-memory doc.
            await fresh_manager.shutdown_all()

    source, state = await _row(db_session, file_id)
    assert source == NEW, "the running client saved its old text over the PUT"
    restored = Doc()
    restored.get("text", type=Text)
    restored.apply_update(bytes(state))
    assert _doc_text(restored) == NEW


# The second case only deletes text, which leaves the CRDT state vector unchanged.
@pytest.mark.parametrize("new_source", [NEW, "# Title\n\nShared ending.\n"])
async def test_put_source_survives_a_room_that_has_editors_but_no_client(
    client, authenticated_user, collab_db, fresh_manager, db_session, monkeypatch, new_source
):
    """std-2jsx. Right after a backend restart, editors can still be in the
    room while this process runs no client for the file. A PUT then writes
    only to the database, and the client that joins later must not save the
    room's old text over it."""
    monkeypatch.setenv("YJS_READY_TIMEOUT_SECS", "5")
    headers = {"Authorization": f"Bearer {authenticated_user['token']}"}
    file_id = await _create_file(client, headers, OLD)
    await _load_like_a_room(file_id)
    _, state_before_put = await _row(db_session, file_id)

    # The open editor holds the doc that was saved before the restart.
    room_doc = Doc()
    room_doc.get("text", type=Text)
    room_doc.apply_update(bytes(state_before_put))

    async with serve(_room_server(room_doc), "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        fresh_manager.websocket_base_url = f"ws://127.0.0.1:{port}"
        assert not fresh_manager.is_running(file_id)
        try:
            response = await client.put(
                f"/files/{file_id}", headers=headers, json={"source": new_source}
            )
            assert response.status_code == 200

            # A new editor arrives and the relay starts a client for the room.
            assert await fresh_manager.start_client(file_id) is True
            reached = await _wait_for(lambda: _doc_text(room_doc) == new_source)
            assert reached, f"the open editor still shows {_doc_text(room_doc)!r}"
        finally:
            await fresh_manager.shutdown_all()

    source, state = await _row(db_session, file_id)
    assert source == new_source, "the client saved the room's old text over the PUT"
    restored = Doc()
    restored.get("text", type=Text)
    restored.apply_update(bytes(state))
    assert _doc_text(restored) == new_source


async def test_put_source_refuses_while_the_live_client_is_reconnecting(
    client, authenticated_user, collab_db, fresh_manager, db_session, monkeypatch
):
    """Writing only to the database here would be lost again: the client
    rejoins a room that still holds the old text and saves it."""
    monkeypatch.setenv("YJS_READY_TIMEOUT_SECS", "0.1")
    headers = {"Authorization": f"Bearer {authenticated_user['token']}"}
    file_id = await _create_file(client, headers, OLD)

    reconnecting = YDocClient(file_id=file_id, websocket_url="ws://unused")
    never_done = asyncio.get_running_loop().create_future()
    fresh_manager.clients[file_id] = reconnecting
    fresh_manager.tasks[file_id] = never_done
    try:
        response = await client.put(f"/files/{file_id}", headers=headers, json={"source": NEW})
    finally:
        never_done.cancel()

    assert response.status_code == 503
    source, _ = await _row(db_session, file_id)
    assert source == OLD


@pytest.mark.parametrize(
    "old, new",
    [
        (OLD, NEW),
        ("", "abc"),
        ("abc", ""),
        ("aaaa", "aa"),
        ("aa", "aaaa"),
        ("x😀y", "x😃y"),
        ("é", "e"),
        ("same", "same"),
    ],
)
def test_replace_text_edits_only_the_changed_middle(old, new):
    doc = Doc()
    text = doc.get("text", type=Text)
    with doc.transaction():
        text.insert(0, old)
    peer = Doc()
    peer.get("text", type=Text)
    peer.apply_update(doc.get_update())

    replace_text(doc, text, new)
    assert str(text) == new

    peer.apply_update(doc.get_update(peer.get_state()))
    assert _doc_text(peer) == new
