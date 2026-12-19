"""Read-only files (std-vmhn).

The owner of a file can switch it to read-only. Then no one can change its
source, and readers can highlight the paper. Imported files start read-only.
A read-only file never goes back to editable. To edit it, a person makes an
editable copy, which has no highlights. Duplicate copies a file exactly, with
the duplicating person's own highlights.
"""

import io
import shutil
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient


pytestmark = pytest.mark.asyncio

ANCHOR = {
    "id": "h1",
    "start": {"src": "12", "offset": 0},
    "end": {"src": "12", "offset": 5},
    "text": "hello",
    "created": 1,
}


async def _create_file(client: AsyncClient, headers: dict, user_id: int, source="content") -> int:
    resp = await client.post(
        "/files",
        headers=headers,
        json={"title": "Test", "owner_id": user_id, "source": source},
    )
    assert resp.status_code == 200
    return resp.json()["id"]


async def _set_read_only(client: AsyncClient, headers: dict, file_id: int, value: bool):
    return await client.put(f"/files/{file_id}/read-only", headers=headers, json={"read_only": value})


async def _share(client: AsyncClient, headers: dict, file_id: int, user_id: int, role: str):
    resp = await client.post(
        f"/files/{file_id}/permissions", headers=headers, json={"user_id": user_id, "role": role}
    )
    assert resp.status_code in (200, 201)


async def _highlight(client: AsyncClient, headers: dict, file_id: int):
    return await client.post(
        "/annotations/",
        headers=headers,
        json={"file_id": file_id, "color": "yellow", "anchor_data": ANCHOR, "selected_text": "hello"},
    )


@pytest.fixture
def owner(authenticated_user):
    return authenticated_user["user_id"], {"Authorization": f"Bearer {authenticated_user['token']}"}


@pytest.fixture
def other(second_authenticated_user):
    return second_authenticated_user["user_id"], {
        "Authorization": f"Bearer {second_authenticated_user['token']}"
    }


# ---------------------------------------------------------------------------
# The flag


async def test_a_new_file_is_editable(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    resp = await client.get(f"/files/{fid}", headers=h)
    assert resp.json()["read_only"] is False


async def test_the_owner_turns_read_only_on(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    resp = await _set_read_only(client, h, fid, True)
    assert resp.status_code == 200
    assert resp.json()["read_only"] is True
    assert (await client.get(f"/files/{fid}", headers=h)).json()["read_only"] is True


@pytest.mark.parametrize("role", ["EDITOR", "COMMENTER"])
async def test_only_the_owner_can_switch(client: AsyncClient, owner, other, role):
    uid, h = owner
    oid, oh = other
    fid = await _create_file(client, h, uid)
    await _share(client, h, fid, oid, role)
    assert (await _set_read_only(client, oh, fid, True)).status_code == 403
    assert (await client.get(f"/files/{fid}", headers=h)).json()["read_only"] is False


async def test_a_stranger_cannot_switch(client: AsyncClient, owner, other):
    uid, h = owner
    _, oh = other
    fid = await _create_file(client, h, uid)
    assert (await _set_read_only(client, oh, fid, True)).status_code in (403, 404)


async def test_the_file_list_shows_read_only(client: AsyncClient, owner):
    uid, h = owner
    ro = await _create_file(client, h, uid)
    ed = await _create_file(client, h, uid)
    await _set_read_only(client, h, ro, True)
    files = {f["id"]: f for f in (await client.get(f"/users/{uid}/files", headers=h)).json()}
    assert files[ro]["read_only"] is True
    assert files[ed]["read_only"] is False


async def test_a_shared_file_shows_read_only_to_others(client: AsyncClient, owner, other):
    uid, h = owner
    oid, oh = other
    fid = await _create_file(client, h, uid)
    await _share(client, h, fid, oid, "COMMENTER")
    await _set_read_only(client, h, fid, True)
    files = {f["id"]: f for f in (await client.get(f"/users/{oid}/files", headers=oh)).json()}
    assert files[fid]["read_only"] is True


# ---------------------------------------------------------------------------
# No one changes the source


async def test_saving_source_to_a_read_only_file_is_refused(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid, source="original")
    await _set_read_only(client, h, fid, True)
    resp = await client.put(f"/files/{fid}", headers=h, json={"title": "Test", "source": "changed"})
    assert resp.status_code == 409
    assert (await client.get(f"/files/{fid}", headers=h)).json()["source"] == "original"


async def test_an_editor_cannot_save_source_to_a_read_only_file(client: AsyncClient, owner, other):
    uid, h = owner
    oid, oh = other
    fid = await _create_file(client, h, uid, source="original")
    await _share(client, h, fid, oid, "EDITOR")
    await _set_read_only(client, h, fid, True)
    resp = await client.put(f"/files/{fid}", headers=oh, json={"title": "Test", "source": "changed"})
    assert resp.status_code == 409
    assert (await client.get(f"/files/{fid}", headers=h)).json()["source"] == "original"


async def test_renaming_a_read_only_file_is_allowed(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid, source="original")
    await _set_read_only(client, h, fid, True)
    resp = await client.put(f"/files/{fid}", headers=h, json={"title": "New title"})
    assert resp.status_code == 200
    got = (await client.get(f"/files/{fid}", headers=h)).json()
    assert got["title"] == "New title"
    assert got["source"] == "original"


async def test_the_collab_token_for_a_read_only_file_cannot_write(client: AsyncClient, owner):
    """The multi-player server drops writes from sockets whose role is not
    OWNER, EDITOR or backend, so a read-only file hands out COMMENTER tokens."""
    from aris.collaboration.auth import decode_collab_token

    uid, h = owner
    fid = await _create_file(client, h, uid)
    await _set_read_only(client, h, fid, True)
    with patch("aris.routes.file_collab.get_collaboration_manager") as mock_get:
        mock_get.return_value.start_client = AsyncMock(return_value=True)
        resp = await client.post(f"/files/{fid}/collab/start", headers=h)
    assert resp.status_code == 200
    assert decode_collab_token(resp.json()["token"])["role"] == "COMMENTER"


async def test_the_collab_token_for_an_editable_file_keeps_the_role(client: AsyncClient, owner):
    from aris.collaboration.auth import decode_collab_token

    uid, h = owner
    fid = await _create_file(client, h, uid)
    with patch("aris.routes.file_collab.get_collaboration_manager") as mock_get:
        mock_get.return_value.start_client = AsyncMock(return_value=True)
        resp = await client.post(f"/files/{fid}/collab/start", headers=h)
    assert decode_collab_token(resp.json()["token"])["role"] == "OWNER"


# ---------------------------------------------------------------------------
# A read-only file stays read-only


async def _own_highlights(client: AsyncClient, headers: dict, file_id: int) -> list:
    resp = await client.get(f"/annotations/?file_id={file_id}", headers=headers)
    assert resp.status_code == 200
    return resp.json()


async def test_a_read_only_file_cannot_be_made_editable(client: AsyncClient, owner, other):
    uid, h = owner
    oid, oh = other
    fid = await _create_file(client, h, uid)
    await _share(client, h, fid, oid, "COMMENTER")
    await _set_read_only(client, h, fid, True)
    await _highlight(client, h, fid)
    await _highlight(client, oh, fid)
    resp = await _set_read_only(client, h, fid, False)
    assert resp.status_code == 409
    assert (await client.get(f"/files/{fid}", headers=h)).json()["read_only"] is True
    assert len(await _own_highlights(client, h, fid)) == 1
    assert len(await _own_highlights(client, oh, fid)) == 1


async def test_turning_read_only_on_again_keeps_highlights(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    await _set_read_only(client, h, fid, True)
    await _highlight(client, h, fid)
    assert (await _set_read_only(client, h, fid, True)).status_code == 200
    assert len(await _own_highlights(client, h, fid)) == 1


async def test_the_highlight_count_is_gone(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    resp = await client.get(f"/annotations/count?file_id={fid}", headers=h)
    assert resp.status_code in (404, 405, 422)


# ---------------------------------------------------------------------------
# Imported and duplicated files


@pytest.mark.skipif(shutil.which("pandoc") is None, reason="pandoc not installed")
async def test_an_imported_file_starts_read_only(authenticated_client: AsyncClient):
    resp = await authenticated_client.post(
        "/files/import",
        files={"file": ("paper.md", io.BytesIO(b"# My Paper\n\nHello.\n"), "text/plain")},
    )
    assert resp.status_code == 200
    fid = resp.json()["id"]
    assert (await authenticated_client.get(f"/files/{fid}")).json()["read_only"] is True


async def test_a_duplicate_of_a_read_only_file_stays_read_only_with_my_highlights(
    client: AsyncClient, owner, other
):
    uid, h = owner
    oid, oh = other
    fid = await _create_file(client, h, uid, source="original")
    await _share(client, h, fid, oid, "COMMENTER")
    await _set_read_only(client, h, fid, True)
    await _highlight(client, h, fid)
    await _highlight(client, oh, fid)
    resp = await client.post(f"/files/{fid}/duplicate", headers=oh)
    assert resp.status_code == 200
    copy = resp.json()["id"]
    got = (await client.get(f"/files/{copy}", headers=oh)).json()
    assert got["read_only"] is True
    assert got["source"] == "original"
    mine = await _own_highlights(client, oh, copy)
    assert [(r["color"], r["anchor_data"], r["selected_text"]) for r in mine] == [
        ("yellow", ANCHOR, "hello")
    ]
    assert len(await _own_highlights(client, oh, fid)) == 1
    assert len(await _own_highlights(client, h, fid)) == 1


async def test_a_duplicate_of_an_editable_file_is_editable(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    copy = (await client.post(f"/files/{fid}/duplicate", headers=h)).json()["id"]
    assert (await client.get(f"/files/{copy}", headers=h)).json()["read_only"] is False


async def test_an_editable_copy_of_a_read_only_file_has_no_highlights(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid, source="original")
    await _set_read_only(client, h, fid, True)
    await _highlight(client, h, fid)
    resp = await client.post(f"/files/{fid}/duplicate?editable=true", headers=h)
    assert resp.status_code == 200
    copy = resp.json()["id"]
    got = (await client.get(f"/files/{copy}", headers=h)).json()
    assert got["read_only"] is False
    assert got["source"] == "original"
    assert await _own_highlights(client, h, copy) == []
    assert (await client.get(f"/files/{fid}", headers=h)).json()["read_only"] is True
    assert len(await _own_highlights(client, h, fid)) == 1
    resp = await client.put(f"/files/{copy}", headers=h, json={"title": "T", "source": "changed"})
    assert resp.status_code == 200
