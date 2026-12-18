import asyncio
import logging
import re
import threading
from unittest.mock import AsyncMock

import rsm

from aris.crud.render import render, render_structured
from aris.services.asset_resolver import FileAssetResolver


def test_render_success(monkeypatch):
    monkeypatch.setattr(rsm, "render", lambda src, handrails=True, asset_resolver=None: "<p>OK</p>")
    result = asyncio.run(render("src"))
    assert result == "<p>OK</p>"


def test_render_error(monkeypatch, caplog):
    def raise_error(src, handrails=True, asset_resolver=None):
        raise rsm.RSMApplicationError("fail")

    monkeypatch.setattr(rsm, "render", raise_error)
    caplog.set_level(logging.ERROR)
    result = asyncio.run(render("src"))
    assert result == ""
    assert "RSM render failed after" in caplog.text and "fail" in caplog.text


# std-b7d6t0: the CPU-bound rsm.render must run OFF the event-loop thread (via
# asyncio.to_thread), so a long compile does not freeze the uvicorn worker. These
# tests are deterministic: asyncio.run puts the loop on the calling thread, so the
# rsm call runs on a different thread if and only if it was dispatched to a worker.
def test_render_runs_off_the_event_loop_thread(monkeypatch):
    calling_thread = threading.current_thread()
    seen = {}

    def spy(src, handrails=True, asset_resolver=None):
        seen["off_loop"] = threading.current_thread() is not calling_thread
        return "<p>OK</p>"

    monkeypatch.setattr(rsm, "render", spy)
    result = asyncio.run(render("src"))
    assert result == "<p>OK</p>"
    assert seen.get("off_loop") is True, (
        "rsm.render ran on the event-loop thread; wrap it in asyncio.to_thread"
    )


def test_render_structured_runs_off_the_event_loop_thread(monkeypatch):
    calling_thread = threading.current_thread()
    seen = {}

    def spy(src, **kwargs):
        seen["off_loop"] = threading.current_thread() is not calling_thread
        return {"head": "", "body": "<p>OK</p>", "init_script": ""}

    monkeypatch.setattr(rsm, "build", spy)
    # Skip the DB: render_structured only awaits create_for_file for the resolver.
    monkeypatch.setattr(
        FileAssetResolver,
        "create_for_file",
        AsyncMock(return_value=FileAssetResolver({}, file_id=1)),
    )
    result = asyncio.run(render_structured("src", file_id=1, db=object()))
    assert result["body"] == "<p>OK</p>"
    assert seen.get("off_loop") is True, (
        "rsm.build (render_structured) ran on the event-loop thread; wrap it in asyncio.to_thread"
    )


def test_render_structured_has_the_offsets_and_not_the_source_copy():
    """Annotations need the source offsets. The hidden copy of the source would
    only put the source text in the page a second time."""
    result = asyncio.run(render_structured("# T\n\nText.\n"))
    assert "data-source-start=" in result["body"]
    assert '<div class="rsm-source hide">' not in result["body"]


def test_render_structured_returns_dict(monkeypatch):
    from aris.crud.render import render_structured

    monkeypatch.setattr(
        rsm,
        "build",
        lambda src, **kwargs: {
            "head": "H",
            "body": "B",
            "init_script": "S",
        },
    )
    result = asyncio.run(render_structured("src"))
    assert result == {"head": "H", "body": "B", "init_script": "S"}


def test_render_structured_has_the_sidebar():
    """Studio's preview shows RSM's sidebar, so the build includes its strip."""
    from aris.crud.render import render_structured

    result = asyncio.run(render_structured("# T\n\nText.\n"))
    assert 'class="rail-strip"' in result["body"]


def test_render_structured_wraps_non_dict(monkeypatch):
    from aris.crud.render import render_structured

    monkeypatch.setattr(
        rsm,
        "build",
        lambda src, **kwargs: "<p>x</p>",
    )
    result = asyncio.run(render_structured("src"))
    assert result == {"head": "", "body": "<p>x</p>", "init_script": ""}


def test_render_structured_falls_back_on_error(monkeypatch, caplog):
    from aris.crud.render import render_structured

    def boom(src, handrails=True, structured=True, theme_toggle=False):
        raise ValueError("boom")

    monkeypatch.setattr(rsm, "build", boom)
    caplog.set_level(logging.ERROR)
    result = asyncio.run(render_structured("mysrc"))
    assert result == {"head": "", "body": "<p>Rendered: mysrc</p>", "init_script": ""}
    assert "Failed to render structured RSM content" in caplog.text


def test_extract_section_returns_empty_on_render_error(monkeypatch, caplog):
    from aris.crud.utils import extract_section
    from aris.models import File

    def boom(*args, **kwargs):
        raise rsm.RSMApplicationError("bad rsm")

    monkeypatch.setattr(rsm.app, "ProcessorApp", boom)
    caplog.set_level(logging.ERROR)
    result = asyncio.run(extract_section(File(source="broken"), "abstract"))
    assert result == ""
    assert "Failed to render section" in caplog.text


def test_render_structured_applies_saved_reading_choices_before_first_paint():
    """The settings drawer saves the reader's choices under rsm-reading, as the
    RSM sidebar does. prepaint.js applies them before the page is first drawn
    only when its tag carries data-reading."""
    from aris.crud.render import render_structured

    result = asyncio.run(render_structured("Hello.\n"))
    assert re.search(r'<script src="[^"]*prepaint\.js"[^>]*\sdata-reading[\s>]', result["head"])
