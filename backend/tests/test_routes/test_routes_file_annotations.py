"""Reader highlights (std-vmhn).

A highlight is stored as an annotation row. anchor_data holds RSM's saved
highlight: its id, two points (a block's source position and an offset) and the
text. Highlights exist only in read-only files, and each person sees only their
own.
"""

import pytest
from httpx import AsyncClient


pytestmark = pytest.mark.asyncio

ANCHOR = {
    "id": "h1",
    "start": {"src": "12", "offset": 0},
    "end": {"src": "15", "offset": 4},
    "text": "hello world",
    "created": 1734567890000,
}


async def _create_file(client: AsyncClient, headers: dict, user_id: int, read_only=True) -> int:
    resp = await client.post(
        "/files", headers=headers, json={"title": "Test", "owner_id": user_id, "source": "content"}
    )
    assert resp.status_code == 200
    fid = resp.json()["id"]
    if read_only:
        resp = await client.put(f"/files/{fid}/read-only", headers=headers, json={"read_only": True})
        assert resp.status_code == 200
    return fid


async def _share(client: AsyncClient, headers: dict, file_id: int, user_id: int, role="COMMENTER"):
    resp = await client.post(
        f"/files/{file_id}/permissions", headers=headers, json={"user_id": user_id, "role": role}
    )
    assert resp.status_code in (200, 201)
    return resp


async def _create(client: AsyncClient, headers: dict, file_id: int, **over):
    body = {"file_id": file_id, "color": "yellow", "anchor_data": ANCHOR, "selected_text": "hello world"}
    body.update(over)
    return await client.post("/annotations/", headers=headers, json=body)


async def _list(client: AsyncClient, headers: dict, file_id: int):
    return await client.get(f"/annotations/?file_id={file_id}", headers=headers)


@pytest.fixture
def owner(authenticated_user):
    return authenticated_user["user_id"], {"Authorization": f"Bearer {authenticated_user['token']}"}


@pytest.fixture
def other(second_authenticated_user):
    return second_authenticated_user["user_id"], {
        "Authorization": f"Bearer {second_authenticated_user['token']}"
    }


# ---------------------------------------------------------------------------
# Auth


async def test_create_without_auth(client: AsyncClient):
    assert (await client.post("/annotations/", json={})).status_code == 401


async def test_list_without_auth(client: AsyncClient):
    assert (await client.get("/annotations/?file_id=1")).status_code == 401


# ---------------------------------------------------------------------------
# Create


async def test_create_a_highlight(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    resp = await _create(client, h, fid, color="green")
    assert resp.status_code == 201
    got = resp.json()
    assert got["file_id"] == fid
    assert got["owner_id"] == uid
    assert got["color"] == "green"
    assert got["anchor_data"] == ANCHOR
    assert got["selected_text"] == "hello world"
    assert isinstance(got["id"], int)
    assert set(got) == {"id", "file_id", "owner_id", "color", "anchor_data", "selected_text", "created_at"}


@pytest.mark.parametrize("color", ["yellow", "green", "blue", "pink", "purple"])
async def test_every_rsm_color_is_accepted(client: AsyncClient, owner, color):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    assert (await _create(client, h, fid, color=color)).status_code == 201


@pytest.mark.parametrize("color", ["orange", "red", "", "YELLOW"])
async def test_other_colors_are_refused(client: AsyncClient, owner, color):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    assert (await _create(client, h, fid, color=color)).status_code == 422


@pytest.mark.parametrize(
    "anchor",
    [
        {},
        {**ANCHOR, "start": None},
        {**ANCHOR, "start": {"src": 12, "offset": 0}},
        {**ANCHOR, "end": {"src": "15", "offset": "4"}},
        {**ANCHOR, "end": {"src": "15"}},
        {**ANCHOR, "id": 3},
        {**ANCHOR, "text": None},
    ],
)
async def test_a_malformed_anchor_is_refused(client: AsyncClient, owner, anchor):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    assert (await _create(client, h, fid, anchor_data=anchor)).status_code == 422


async def test_highlights_exist_only_in_read_only_files(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid, read_only=False)
    assert (await _create(client, h, fid)).status_code == 409
    assert (await _list(client, h, fid)).json() == []


async def test_a_viewer_can_highlight(client: AsyncClient, owner, other):
    uid, h = owner
    oid, oh = other
    fid = await _create_file(client, h, uid)
    await _share(client, h, fid, oid, "COMMENTER")
    resp = await _create(client, oh, fid)
    assert resp.status_code == 201
    assert resp.json()["owner_id"] == oid


async def test_a_stranger_cannot_highlight(client: AsyncClient, owner, other):
    uid, h = owner
    _, oh = other
    fid = await _create_file(client, h, uid)
    assert (await _create(client, oh, fid)).status_code == 403


# ---------------------------------------------------------------------------
# List


async def test_list_returns_own_highlights(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    a = (await _create(client, h, fid)).json()
    b = (await _create(client, h, fid, color="blue")).json()
    got = (await _list(client, h, fid)).json()
    assert [x["id"] for x in got] == [a["id"], b["id"]]


async def test_each_person_sees_only_their_own(client: AsyncClient, owner, other):
    uid, h = owner
    oid, oh = other
    fid = await _create_file(client, h, uid)
    await _share(client, h, fid, oid)
    mine = (await _create(client, h, fid)).json()
    theirs = (await _create(client, oh, fid)).json()
    assert [x["id"] for x in (await _list(client, h, fid)).json()] == [mine["id"]]
    assert [x["id"] for x in (await _list(client, oh, fid)).json()] == [theirs["id"]]


async def test_list_is_per_file(client: AsyncClient, owner):
    uid, h = owner
    a = await _create_file(client, h, uid)
    b = await _create_file(client, h, uid)
    await _create(client, h, a)
    assert (await _list(client, h, b)).json() == []


async def test_a_stranger_cannot_list(client: AsyncClient, owner, other):
    uid, h = owner
    _, oh = other
    fid = await _create_file(client, h, uid)
    assert (await _list(client, oh, fid)).status_code == 403


# ---------------------------------------------------------------------------
# Recolor


async def test_recolor_own_highlight(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    hl = (await _create(client, h, fid)).json()
    resp = await client.put(f"/annotations/{hl['id']}", headers=h, json={"color": "pink"})
    assert resp.status_code == 200
    assert resp.json()["color"] == "pink"
    assert (await _list(client, h, fid)).json()[0]["color"] == "pink"


async def test_recolor_refuses_other_colors(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    hl = (await _create(client, h, fid)).json()
    resp = await client.put(f"/annotations/{hl['id']}", headers=h, json={"color": "orange"})
    assert resp.status_code == 422


async def test_no_one_recolors_someone_elses_highlight(client: AsyncClient, owner, other):
    uid, h = owner
    oid, oh = other
    fid = await _create_file(client, h, uid)
    await _share(client, h, fid, oid)
    theirs = (await _create(client, oh, fid)).json()
    resp = await client.put(f"/annotations/{theirs['id']}", headers=h, json={"color": "pink"})
    assert resp.status_code == 404
    assert (await _list(client, oh, fid)).json()[0]["color"] == "yellow"


async def test_recolor_a_missing_highlight(client: AsyncClient, owner):
    _, h = owner
    assert (await client.put("/annotations/99999", headers=h, json={"color": "pink"})).status_code == 404


# ---------------------------------------------------------------------------
# Move to other words

MOVED = {
    **ANCHOR,
    "start": {"src": "12", "offset": 6},
    "end": {"src": "16", "offset": 9},
    "text": "world and more",
}


async def test_move_own_highlight(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    hl = (await _create(client, h, fid, color="green")).json()
    resp = await client.put(
        f"/annotations/{hl['id']}",
        headers=h,
        json={"anchor_data": MOVED, "selected_text": "world and more"},
    )
    assert resp.status_code == 200
    assert resp.json()["anchor_data"] == MOVED
    assert resp.json()["selected_text"] == "world and more"
    stored = (await _list(client, h, fid)).json()[0]
    assert stored["anchor_data"] == MOVED
    assert stored["selected_text"] == "world and more"
    assert stored["color"] == "green"


async def test_recolor_keeps_the_words(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    hl = (await _create(client, h, fid)).json()
    await client.put(f"/annotations/{hl['id']}", headers=h, json={"color": "pink"})
    stored = (await _list(client, h, fid)).json()[0]
    assert stored["anchor_data"] == ANCHOR
    assert stored["selected_text"] == "hello world"


async def test_move_and_recolor_in_one_request(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    hl = (await _create(client, h, fid)).json()
    resp = await client.put(
        f"/annotations/{hl['id']}",
        headers=h,
        json={"color": "blue", "anchor_data": MOVED, "selected_text": "world and more"},
    )
    assert resp.status_code == 200
    stored = (await _list(client, h, fid)).json()[0]
    assert stored["color"] == "blue"
    assert stored["anchor_data"] == MOVED


@pytest.mark.parametrize(
    "anchor",
    [
        {},
        {**MOVED, "start": None},
        {**MOVED, "end": {"src": "16", "offset": "9"}},
        {**MOVED, "id": 3},
        {**MOVED, "text": None},
    ],
)
async def test_move_refuses_a_malformed_anchor(client: AsyncClient, owner, anchor):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    hl = (await _create(client, h, fid)).json()
    resp = await client.put(
        f"/annotations/{hl['id']}", headers=h, json={"anchor_data": anchor, "selected_text": "x"}
    )
    assert resp.status_code == 422
    assert (await _list(client, h, fid)).json()[0]["anchor_data"] == ANCHOR


async def test_a_change_of_nothing_is_refused(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    hl = (await _create(client, h, fid)).json()
    assert (await client.put(f"/annotations/{hl['id']}", headers=h, json={})).status_code == 422


async def test_no_one_moves_someone_elses_highlight(client: AsyncClient, owner, other):
    uid, h = owner
    oid, oh = other
    fid = await _create_file(client, h, uid)
    await _share(client, h, fid, oid)
    theirs = (await _create(client, oh, fid)).json()
    resp = await client.put(
        f"/annotations/{theirs['id']}",
        headers=h,
        json={"anchor_data": MOVED, "selected_text": "world and more"},
    )
    assert resp.status_code == 404
    stored = (await _list(client, oh, fid)).json()[0]
    assert stored["anchor_data"] == ANCHOR
    assert stored["selected_text"] == "hello world"


async def test_move_a_missing_highlight(client: AsyncClient, owner):
    _, h = owner
    resp = await client.put(
        "/annotations/99999", headers=h, json={"anchor_data": MOVED, "selected_text": "x"}
    )
    assert resp.status_code == 404


# ---------------------------------------------------------------------------
# Remove


async def test_remove_own_highlight(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    hl = (await _create(client, h, fid)).json()
    assert (await client.delete(f"/annotations/{hl['id']}", headers=h)).status_code == 204
    assert (await _list(client, h, fid)).json() == []


async def test_no_one_removes_someone_elses_highlight(client: AsyncClient, owner, other):
    uid, h = owner
    oid, oh = other
    fid = await _create_file(client, h, uid)
    await _share(client, h, fid, oid)
    theirs = (await _create(client, oh, fid)).json()
    assert (await client.delete(f"/annotations/{theirs['id']}", headers=h)).status_code == 404
    assert len((await _list(client, oh, fid)).json()) == 1


async def test_remove_a_missing_highlight(client: AsyncClient, owner):
    _, h = owner
    assert (await client.delete("/annotations/99999", headers=h)).status_code == 404


async def test_removing_twice_is_not_found(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    hl = (await _create(client, h, fid)).json()
    await client.delete(f"/annotations/{hl['id']}", headers=h)
    assert (await client.delete(f"/annotations/{hl['id']}", headers=h)).status_code == 404


# ---------------------------------------------------------------------------
# People removed from a file


async def test_a_removed_person_keeps_their_highlights(client: AsyncClient, owner, other):
    uid, h = owner
    oid, oh = other
    fid = await _create_file(client, h, uid)
    perm = (await _share(client, h, fid, oid)).json()["id"]
    theirs = (await _create(client, oh, fid)).json()
    resp = await client.delete(f"/files/{fid}/permissions/{perm}", headers=h)
    assert resp.status_code in (200, 204)
    assert (await _list(client, oh, fid)).status_code == 403
    await _share(client, h, fid, oid)
    assert [x["id"] for x in (await _list(client, oh, fid)).json()] == [theirs["id"]]


# ---------------------------------------------------------------------------
# Removed routes


async def test_the_comment_routes_are_gone(client: AsyncClient, owner):
    uid, h = owner
    fid = await _create_file(client, h, uid)
    hl = (await _create(client, h, fid)).json()
    assert (await client.post(f"/annotations/{hl['id']}/messages", headers=h, json={"content": "x"})).status_code in (404, 405)
    assert (await client.get(f"/annotations/{hl['id']}/messages", headers=h)).status_code in (404, 405)
    assert (await client.post(f"/annotations/{hl['id']}/resolve", headers=h)).status_code in (404, 405)
    assert (await client.get("/annotations/messages/1", headers=h)).status_code in (404, 405, 422)
