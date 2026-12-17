"""RSM's CSS and reader scripts are served at fixed addresses, so after an RSM
update a browser that kept an old copy would pair the new HTML with old CSS.
These files must be checked with the server on every load."""

import pytest


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "path",
    ["/braiid/braiid.css", "/static/pygments.css", "/static/onload.js", "/static/tooltips.js"],
)
async def test_rsm_files_are_revalidated_on_every_load(client, path):
    response = await client.get(path)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-cache"


@pytest.mark.asyncio
async def test_unchanged_rsm_file_is_answered_with_not_modified(client):
    first = await client.get("/braiid/braiid.css")
    second = await client.get(
        "/braiid/braiid.css", headers={"If-None-Match": first.headers["etag"]}
    )
    assert second.status_code == 304
    assert second.headers["cache-control"] == "no-cache"
