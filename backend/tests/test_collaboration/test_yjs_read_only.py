"""The backend's collaboration client never saves over a read-only file (std-vmhn).

The multi-player server drops writes from read-only sockets, but a socket that
joined before the owner switched the file to read-only keeps its role until it
reconnects. The backend client's save therefore skips read-only files.
"""

import pytest
from pycrdt import Doc, Text
from sqlalchemy import text

from aris.collaboration import yjs_client
from aris.collaboration.yjs_client import YDocClient
from aris.models import File


class _Session:
    """CollabSession backed by the test's database session."""

    def __init__(self, db):
        self.db = db

    async def __aenter__(self):
        return self.db

    async def __aexit__(self, *exc):
        return False


def _client(file_id: int, content: str) -> YDocClient:
    c = YDocClient(file_id=file_id, websocket_url="ws://x", debounce_ms=50)
    c.doc = Doc()
    c.text = c.doc.get("text", type=Text)
    with c.doc.transaction():
        c.text += content
    return c


async def _file(db_session, test_user, read_only: bool) -> int:
    f = File(title="T", source="original", owner_id=test_user.id, read_only=read_only)
    db_session.add(f)
    await db_session.commit()
    return f.id


async def _source(db_session, file_id: int) -> str:
    row = await db_session.execute(text("SELECT source FROM files WHERE id = :id"), {"id": file_id})
    return row.scalar_one()


@pytest.mark.asyncio
async def test_a_save_never_changes_a_read_only_file(db_session, test_user, monkeypatch):
    monkeypatch.setattr(yjs_client, "CollabSession", lambda: _Session(db_session))
    fid = await _file(db_session, test_user, read_only=True)
    await _client(fid, "changed")._save_to_db()
    assert await _source(db_session, fid) == "original"


@pytest.mark.asyncio
async def test_a_save_changes_an_editable_file(db_session, test_user, monkeypatch):
    monkeypatch.setattr(yjs_client, "CollabSession", lambda: _Session(db_session))
    fid = await _file(db_session, test_user, read_only=False)
    await _client(fid, "changed")._save_to_db()
    assert await _source(db_session, fid) == "changed"
