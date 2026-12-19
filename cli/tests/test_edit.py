"""Tests for studio edit command (std-pj48)."""

import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, patch

import jwt
import pytest
import responses
from click.testing import CliRunner

from cli import cli
from cli.commands.edit import _apply_edit, _compute_diff_ops, apply_unified_diff
from cli.core import build_room_url


class TestBuildRoomUrl:
    """Test Y.js room URL construction."""

    def _session_with(self, tmp_path: Path, **extra: str) -> Path:
        session_file = tmp_path / "session.json"
        session_file.write_text(
            json.dumps({"access_token": "a", "refresh_token": "r", "user": {"id": 1}, **extra})
        )
        return session_file

    def test_default_without_session(self, tmp_path: Path) -> None:
        with (
            patch.dict("os.environ", {}, clear=True),
            patch("cli.core.SESSION_FILE", tmp_path / "nonexistent.json"),
        ):
            assert build_room_url(42) == "ws://localhost:1234/file-42"

    def test_uses_session_ws(self, tmp_path: Path) -> None:
        session_file = self._session_with(tmp_path, ws="wss://ws.example")
        with (
            patch.dict("os.environ", {"VITE_MULTIPLAYER_URL": "ws://other:9999"}),
            patch("cli.core.SESSION_FILE", session_file),
        ):
            assert build_room_url(42) == "wss://ws.example/file-42"

    def test_env_url_when_session_has_no_ws(self, tmp_path: Path) -> None:
        session_file = self._session_with(tmp_path)
        with (
            patch.dict("os.environ", {"VITE_MULTIPLAYER_URL": "ws://custom:9999"}),
            patch("cli.core.SESSION_FILE", session_file),
        ):
            assert build_room_url(42) == "ws://custom:9999/file-42"

    def test_room_name_has_no_env_suffix(self, tmp_path: Path) -> None:
        """The frontend joins `file-{id}`; a suffixed name is a different y-websocket room."""
        with (
            patch.dict("os.environ", {"VITE_ENV": "ci", "ENV": "local"}),
            patch("cli.core.SESSION_FILE", tmp_path / "nonexistent.json"),
        ):
            assert build_room_url(42).endswith("/file-42")


class TestRunEditAndPatch:
    """The edit paths must get a collab token and authenticate before syncing."""

    SERVER = "https://api.example"
    WS = "wss://ws.example"

    def _session(self, tmp_path: Path) -> Path:
        token = jwt.encode({"sub": "1", "exp": 9999999999}, "secret", algorithm="HS256")
        session_file = tmp_path / "session.json"
        session_file.write_text(
            json.dumps(
                {
                    "access_token": token,
                    "refresh_token": "r",
                    "user": {"id": 1},
                    "server": self.SERVER,
                    "ws": self.WS,
                }
            )
        )
        return session_file

    def _room(self, content: str) -> AsyncMock:
        from pycrdt import Doc, Text
        from pycrdt._sync import YSyncMessageType, create_message

        server_doc = Doc()
        server_doc.get("text", type=Text).insert(0, content)
        step2 = create_message(server_doc.get_update(), YSyncMessageType.SYNC_STEP2)
        ws = AsyncMock()
        ws.recv = AsyncMock(side_effect=[json.dumps({"type": "auth_ok"}), step2])
        return ws

    def _connect_factory(self, ws: AsyncMock) -> Any:
        urls: list[str] = []

        @asynccontextmanager
        async def _connect(url: str, **kwargs: Any) -> Any:
            urls.append(url)
            yield ws

        _connect.urls = urls  # type: ignore[attr-defined]
        return _connect

    @responses.activate
    @pytest.mark.parametrize("mode", ["edit", "patch"])
    def test_authenticates_first_on_session_ws(self, tmp_path: Path, mode: str) -> None:
        from cli.commands.edit import _run_edit, _run_patch
        from cli.core import StudioAPI

        responses.add(
            responses.POST,
            f"{self.SERVER}/files/200/collab/start",
            json={"status": "ok", "token": "collab-tok"},
            status=200,
        )
        ws = self._room("hello\n")
        connect = self._connect_factory(ws)

        with (
            patch("cli.core.SESSION_FILE", self._session(tmp_path)),
            patch("cli.commands.edit.connect", connect),
        ):
            api = StudioAPI()
            if mode == "edit":
                result = _run_edit(200, "hello world\n", api)
            else:
                result = _run_patch(200, "@@ -1,1 +1,1 @@\n-hello\n+hello world\n", api)

        assert result["status"] == "ok"
        assert connect.urls == [f"{self.WS}/file-200"]
        first_frame = ws.send.call_args_list[0].args[0]
        assert json.loads(first_frame) == {"type": "auth", "token": "collab-tok"}


class TestApplyEdit:
    """Test the core Y.js edit logic in isolation."""

    @pytest.fixture()
    def mock_ws(self) -> AsyncMock:
        ws = AsyncMock()
        # Simulate SyncStep2 response: msg_type=0 (sync), sub-type=1 (step2), empty update
        from pycrdt import Doc, create_sync_message, handle_sync_message

        # Build a real SyncStep2 reply from a fresh doc
        server_doc = Doc()
        sync_step1 = create_sync_message(Doc())  # client's step1
        # handle_sync_message returns a SyncStep2 reply
        step2_reply = handle_sync_message(sync_step1[1:], server_doc)

        # recv returns step2 then raises StopAsyncIteration
        ws.recv = AsyncMock(side_effect=[step2_reply])
        ws.send = AsyncMock()
        ws.close = AsyncMock()
        return ws

    def test_apply_edit_replaces_content(self, mock_ws: AsyncMock) -> None:
        """_apply_edit connects, syncs, replaces text, and disconnects."""
        new_source = "::article\n\n# Hello World\n\n::\n"

        async def run() -> dict:
            return await _apply_edit(mock_ws, 200, new_source)

        result = asyncio.run(run())

        assert result["file_id"] == 200
        assert result["chars_written"] == len(new_source)
        assert result["status"] == "ok"
        # Must have sent at least SyncStep1 + the update + close
        assert mock_ws.send.call_count >= 2

    def test_apply_edit_replaces_existing_content(self, mock_ws: AsyncMock) -> None:
        """_apply_edit replaces pre-existing text in the room."""
        from pycrdt import Doc, Text, create_sync_message, handle_sync_message

        # Build a server doc with existing content
        server_doc = Doc()
        server_text = server_doc.get("text", type=Text)
        server_text += "old content here"

        # Re-create mock_ws.recv to return step2 from populated doc
        client_doc = Doc()
        sync_step1 = create_sync_message(client_doc)
        step2_reply = handle_sync_message(sync_step1[1:], server_doc)

        mock_ws.recv = AsyncMock(side_effect=[step2_reply])

        new_source = "new content"

        async def run() -> dict:
            return await _apply_edit(mock_ws, 200, new_source)

        result = asyncio.run(run())
        assert result["chars_written"] == len(new_source)
        assert result["status"] == "ok"

    def test_apply_edit_empty_source(self, mock_ws: AsyncMock) -> None:
        """_apply_edit handles empty source (clears document)."""

        async def run() -> dict:
            return await _apply_edit(mock_ws, 200, "")

        result = asyncio.run(run())
        assert result["chars_written"] == 0
        assert result["status"] == "ok"


class TestEditCommand:
    """Test the click command integration."""

    def _make_session(self, tmp_path: Path) -> Path:
        valid_token = jwt.encode(
            {"sub": "1", "exp": 9999999999}, "secret", algorithm="HS256"
        )
        session_file = tmp_path / "session.json"
        session_file.write_text(
            json.dumps(
                {
                    "access_token": valid_token,
                    "refresh_token": "refresh",
                    "user": {"id": 1},
                }
            )
        )
        return session_file

    def test_edit_requires_source_or_stdin(self, tmp_path: Path) -> None:
        """Edit command fails if neither --source nor --stdin is given."""
        session_file = self._make_session(tmp_path)
        with patch("cli.core.SESSION_FILE", session_file):
            runner = CliRunner()
            result = runner.invoke(cli, ["file", "-f", "200", "edit"])
            assert result.exit_code != 0
            assert "source" in result.output.lower() or "stdin" in result.output.lower()

    def test_edit_rejects_both_source_and_stdin(self, tmp_path: Path) -> None:
        """Edit command fails if both --source and --stdin are given."""
        source_file = tmp_path / "test.rsm"
        source_file.write_text("content")
        session_file = self._make_session(tmp_path)
        with patch("cli.core.SESSION_FILE", session_file):
            runner = CliRunner()
            result = runner.invoke(
                cli, ["file", "-f", "200", "edit", "--source", str(source_file), "--stdin"]
            )
            assert result.exit_code != 0

    def test_edit_not_logged_in(self, tmp_path: Path) -> None:
        """Edit command fails without login."""
        with patch("cli.core.SESSION_FILE", tmp_path / "nonexistent.json"):
            runner = CliRunner()
            result = runner.invoke(cli, ["file", "-f", "200", "edit", "--stdin"], input="hello")
            assert result.exit_code != 0
            assert "Not logged in" in result.output

    def test_edit_from_file(self, tmp_path: Path) -> None:
        """Edit command reads source from file and calls _apply_edit."""
        source_file = tmp_path / "test.rsm"
        source_file.write_text("::article\n\n# Test\n\n::\n")
        session_file = self._make_session(tmp_path)

        mock_result = {
            "file_id": 200,
            "chars_written": 25,
            "status": "ok",
        }

        with (
            patch("cli.core.SESSION_FILE", session_file),
            patch("cli.commands.edit._run_edit", return_value=mock_result),
            patch("cli.core.StudioAPI.get_file", return_value={"id": 200, "read_only": False}),
        ):
            runner = CliRunner()
            result = runner.invoke(
                cli, ["file", "-f", "200", "edit", "--source", str(source_file)]
            )
            assert result.exit_code == 0
            assert "200" in result.output

    def test_edit_from_stdin(self, tmp_path: Path) -> None:
        """Edit command reads source from stdin."""
        session_file = self._make_session(tmp_path)

        mock_result = {
            "file_id": 200,
            "chars_written": 5,
            "status": "ok",
        }

        with (
            patch("cli.core.SESSION_FILE", session_file),
            patch("cli.commands.edit._run_edit", return_value=mock_result),
            patch("cli.core.StudioAPI.get_file", return_value={"id": 200, "read_only": False}),
        ):
            runner = CliRunner()
            result = runner.invoke(
                cli, ["file", "-f", "200", "edit", "--stdin"], input="hello"
            )
            assert result.exit_code == 0

    def test_edit_json_output(self, tmp_path: Path) -> None:
        """Edit command outputs JSON when --json is given."""
        session_file = self._make_session(tmp_path)

        mock_result = {
            "file_id": 200,
            "chars_written": 5,
            "status": "ok",
        }

        with (
            patch("cli.core.SESSION_FILE", session_file),
            patch("cli.commands.edit._run_edit", return_value=mock_result),
            patch("cli.core.StudioAPI.get_file", return_value={"id": 200, "read_only": False}),
        ):
            runner = CliRunner()
            result = runner.invoke(
                cli, ["file", "-f", "200", "edit", "--stdin", "--json"], input="hello"
            )
            assert result.exit_code == 0
            data = json.loads(result.output)
            assert data["status"] == "ok"
            assert data["file_id"] == 200


    def test_edit_refuses_a_read_only_file(self, tmp_path: Path) -> None:
        """A read-only file's source can't change, so edit stops before connecting."""
        session_file = self._make_session(tmp_path)
        with (
            patch("cli.core.SESSION_FILE", session_file),
            patch("cli.commands.edit._run_edit") as run_edit,
            patch("cli.commands.edit._run_patch") as run_patch,
            patch("cli.core.StudioAPI.get_file", return_value={"id": 200, "read_only": True}),
        ):
            runner = CliRunner()
            result = runner.invoke(cli, ["file", "-f", "200", "edit", "--stdin"], input="hello")
            assert result.exit_code != 0
            assert "read-only" in result.output
            assert "editable copy" in result.output
            run_edit.assert_not_called()
            run_patch.assert_not_called()

    def test_edit_refuses_a_read_only_file_as_json(self, tmp_path: Path) -> None:
        session_file = self._make_session(tmp_path)
        with (
            patch("cli.core.SESSION_FILE", session_file),
            patch("cli.commands.edit._run_edit") as run_edit,
            patch("cli.core.StudioAPI.get_file", return_value={"id": 200, "read_only": True}),
        ):
            runner = CliRunner()
            result = runner.invoke(
                cli, ["file", "-f", "200", "edit", "--stdin", "--json"], input="hello"
            )
            assert result.exit_code != 0
            data = json.loads(result.output)
            assert data["status"] == "error"
            assert "read-only" in data["error"]
            run_edit.assert_not_called()


class TestDiffOps:
    """Regression tests for _compute_diff_ops (replace bug fix)."""

    def _apply_ops(self, old: str, new: str) -> str:
        """Apply diff ops to old string and verify result matches new."""
        from pycrdt import Doc, Text

        doc = Doc()
        text = doc.get("text", type=Text)
        with doc.transaction():
            text += old

        ops = _compute_diff_ops(old, new)
        with doc.transaction():
            for op in reversed(ops):
                if op[0] == "replace":
                    _, start, end, new_content = op
                    del text[start:end]
                    text.insert(start, new_content)
                elif op[0] == "delete":
                    _, start, end = op
                    del text[start:end]
                elif op[0] == "insert":
                    _, offset, content = op
                    text.insert(offset, content)

        return str(text)

    def test_replace_single_word(self):
        result = self._apply_ops("hello world", "hello WORLD")
        assert result == "hello WORLD"

    def test_replace_multiple_locations(self):
        result = self._apply_ops("aaa bbb ccc", "AAA bbb CCC")
        assert result == "AAA bbb CCC"

    def test_insert_only(self):
        result = self._apply_ops("hello world", "hello beautiful world")
        assert result == "hello beautiful world"

    def test_delete_only(self):
        result = self._apply_ops("hello beautiful world", "hello world")
        assert result == "hello world"

    def test_no_change(self):
        result = self._apply_ops("hello world", "hello world")
        assert result == "hello world"

    def test_large_document_single_edit(self):
        old = "line1\nline2\nline3\nline4\nline5\n" * 100
        new = old.replace("line3", "LINE_THREE", 1)
        result = self._apply_ops(old, new)
        assert result == new


class TestApplyUnifiedDiff:
    """Tests for unified diff patch application."""

    def test_simple_replacement(self):
        source = "line1\nline2\nline3\nline4\n"
        patch = """\
--- a/file.rsm
+++ b/file.rsm
@@ -2,1 +2,1 @@
-line2
+LINE_TWO
"""
        result = apply_unified_diff(source, patch)
        assert "LINE_TWO" in result
        assert "line2" not in result

    def test_insertion(self):
        source = "line1\nline2\nline3\n"
        patch = """\
--- a/file.rsm
+++ b/file.rsm
@@ -2,2 +2,3 @@
 line2
+inserted
 line3
"""
        result = apply_unified_diff(source, patch)
        assert "inserted" in result

    def test_context_mismatch_rejects(self):
        source = "line1\nline2\nline3\n"
        patch = """\
--- a/file.rsm
+++ b/file.rsm
@@ -2,1 +2,1 @@
-wrong_line
+replacement
"""
        with pytest.raises(ValueError, match="mismatch"):
            apply_unified_diff(source, patch)

    def test_multiple_hunks(self):
        source = "aaa\nbbb\nccc\nddd\neee\n"
        patch = """\
--- a/file.rsm
+++ b/file.rsm
@@ -1,1 +1,1 @@
-aaa
+AAA
@@ -5,1 +5,1 @@
-eee
+EEE
"""
        result = apply_unified_diff(source, patch)
        assert result.startswith("AAA\n")
        assert "EEE" in result
        assert "bbb" in result
