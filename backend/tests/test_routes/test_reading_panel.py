"""Studio's settings drawer shows RSM's Reading panel, so its choices are the
sidebar's choices. The markup comes from rsm.reading_panel()."""

import pytest
import rsm


@pytest.mark.asyncio
async def test_reading_panel_is_rsms_panel(client):
    response = await client.get("/reading-panel")
    assert response.status_code == 200
    assert response.json() == {"html": rsm.reading_panel()}


@pytest.mark.asyncio
async def test_reading_panel_needs_no_sign_in(client):
    response = await client.get("/reading-panel", headers={"Authorization": ""})
    assert response.status_code == 200
