"""braiid.css imports pygments.css by a relative address, so the file must be
served next to it under /braiid. Without it code blocks get no syntax colours."""

import pytest


@pytest.mark.asyncio
async def test_pygments_css_is_served_next_to_braiid_css(client):
    response = await client.get("/braiid/pygments.css")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/css")
    assert response.text.startswith("/* RSM Code Block Syntax Highlighting")


@pytest.mark.asyncio
async def test_braiid_css_imports_pygments_css_by_relative_address(client):
    response = await client.get("/braiid/braiid.css")
    assert "@import url('pygments.css')" in response.text
