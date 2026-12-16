"""Tests for studio read command."""

import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from unittest.mock import AsyncMock, patch

import jwt
import responses
from click.testing import CliRunner
from pycrdt import Doc, Text
from pycrdt._sync import YSyncMessageType, create_message

from cli import cli
from cli.core import get_multiplayer_url


SERVER = "https://api.example"
WS = "wss://ws.example"
COLLAB_TOKEN = "collab-token-for-file"
ACCESS_TOKEN = jwt.encode({"sub": "1", "exp": 9999999999}, "secret", algorithm="HS256")


def _make_session_file(tmp_path: Path) -> Path:
    """Create a valid session file signed in to a remote server and return its path."""
    session_file = tmp_path / "session.json"
    session_file.write_text(
        json.dumps(
            {
                "access_token": ACCESS_TOKEN,
                "refresh_token": "refresh",
                "user": {"id": 1, "email": "test@example.com"},
                "server": SERVER,
                "ws": WS,
            }
        )
    )
    return session_file


def _add_collab_start(file_id: int) -> None:
    responses.add(
        responses.POST,
        f"{SERVER}/files/{file_id}/collab/start",
        json={"status": "ok", "token": COLLAB_TOKEN},
        status=200,
    )


def _mock_room(content: str) -> AsyncMock:
    """A WebSocket that accepts the auth frame, then answers the sync with `content`."""
    mock_ws = AsyncMock()
    mock_ws.recv = AsyncMock(
        side_effect=[json.dumps({"type": "auth_ok"}), _build_sync_step2(content)]
    )
    return mock_ws


def _build_sync_step2(content: str) -> bytes:
    """Build a SyncStep2 message containing document content."""
    doc = Doc()
    text = doc.get("text", type=Text)
    text += content
    update = doc.get_update()
    return create_message(update, YSyncMessageType.SYNC_STEP2)


def _mock_ws_connect(mock_ws):
    """Return a callable that mimics websockets.connect() as async context manager."""
    connected_urls: list[str] = []

    @asynccontextmanager
    async def _connect(url, **kwargs):
        connected_urls.append(url)
        yield mock_ws

    def factory(url, **kwargs):
        return _connect(url, **kwargs)

    factory.connected_urls = connected_urls
    return factory


class TestGetMultiplayerUrl:
    """Test multiplayer URL configuration."""

    def test_default(self) -> None:
        with patch.dict(os.environ, {}, clear=True):
            url = get_multiplayer_url()
            assert url == "ws://localhost:1234"

    def test_from_env(self) -> None:
        with patch.dict(os.environ, {"VITE_MULTIPLAYER_URL": "ws://custom:9999"}):
            url = get_multiplayer_url()
            assert url == "ws://custom:9999"


class TestReadCommand:
    """Test the `studio read` command."""

    def test_read_without_login(self, tmp_path: Path) -> None:
        """Read command fails without login."""
        with patch("cli.core.SESSION_FILE", tmp_path / "nonexistent.json"):
            runner = CliRunner()
            result = runner.invoke(cli, ["file", "-f", "42", "read"])
            assert result.exit_code != 0
            assert "Not logged in" in result.output

    @responses.activate
    def test_read_prints_content_to_stdout(self, tmp_path: Path) -> None:
        """Read command connects to Y.js, syncs, and prints document content."""
        session_file = _make_session_file(tmp_path)
        _add_collab_start(42)
        mock_ws = _mock_room("Hello, world!")
        factory = _mock_ws_connect(mock_ws)

        with patch("cli.core.SESSION_FILE", session_file):
            with patch("cli.commands.read.ws_connect", factory):
                runner = CliRunner()
                result = runner.invoke(cli, ["file", "-f", "42", "read"])

                assert result.exit_code == 0
                assert "Hello, world!" in result.output

    @responses.activate
    def test_read_json_flag(self, tmp_path: Path) -> None:
        """Read command with --json outputs JSON with file_id and content."""
        session_file = _make_session_file(tmp_path)
        _add_collab_start(42)
        mock_ws = _mock_room("Some RSM content")
        factory = _mock_ws_connect(mock_ws)

        with patch("cli.core.SESSION_FILE", session_file):
            with patch("cli.commands.read.ws_connect", factory):
                runner = CliRunner()
                result = runner.invoke(cli, ["file", "-f", "42", "read", "--json"])

                assert result.exit_code == 0
                data = json.loads(result.output)
                assert data["file_id"] == 42
                assert data["content"] == "Some RSM content"

    @responses.activate
    def test_read_output_flag(self, tmp_path: Path) -> None:
        """Read command with --output writes content to file."""
        session_file = _make_session_file(tmp_path)
        output_file = tmp_path / "output.rsm"
        _add_collab_start(42)
        mock_ws = _mock_room("File content here")
        factory = _mock_ws_connect(mock_ws)

        with patch("cli.core.SESSION_FILE", session_file):
            with patch("cli.commands.read.ws_connect", factory):
                runner = CliRunner()
                result = runner.invoke(cli, ["file", "-f", "42", "read", "--output", str(output_file)])

                assert result.exit_code == 0
                assert output_file.read_text() == "File content here"

    @responses.activate
    def test_read_empty_document(self, tmp_path: Path) -> None:
        """Read command handles empty documents."""
        session_file = _make_session_file(tmp_path)
        _add_collab_start(42)
        mock_ws = _mock_room("")
        factory = _mock_ws_connect(mock_ws)

        with patch("cli.core.SESSION_FILE", session_file):
            with patch("cli.commands.read.ws_connect", factory):
                runner = CliRunner()
                result = runner.invoke(cli, ["file", "-f", "42", "read"])

                assert result.exit_code == 0

    @responses.activate
    def test_read_connection_error(self, tmp_path: Path) -> None:
        """Read command reports connection errors."""
        session_file = _make_session_file(tmp_path)
        _add_collab_start(42)

        @asynccontextmanager
        async def failing_connect(url, **kwargs):
            raise OSError("Connection refused")
            yield

        with patch("cli.core.SESSION_FILE", session_file):
            with patch("cli.commands.read.ws_connect", failing_connect):
                runner = CliRunner()
                result = runner.invoke(cli, ["file", "-f", "42", "read"])

                assert result.exit_code != 0
                assert "Connection refused" in result.output

    @responses.activate
    def test_read_sends_sync_step1(self, tmp_path: Path) -> None:
        """Read command sends SyncStep1 to initiate sync."""
        session_file = _make_session_file(tmp_path)
        _add_collab_start(42)
        mock_ws = _mock_room("test")
        factory = _mock_ws_connect(mock_ws)

        with patch("cli.core.SESSION_FILE", session_file):
            with patch("cli.commands.read.ws_connect", factory):
                runner = CliRunner()
                result = runner.invoke(cli, ["file", "-f", "42", "read"])

                assert result.exit_code == 0
                mock_ws.send.assert_called()

    @responses.activate
    def test_read_connects_to_correct_room(self, tmp_path: Path) -> None:
        """Read command connects to the correct Y.js room for the file_id."""
        session_file = _make_session_file(tmp_path)
        _add_collab_start(99)
        mock_ws = _mock_room("test")
        factory = _mock_ws_connect(mock_ws)

        with patch("cli.core.SESSION_FILE", session_file):
            with patch("cli.commands.read.ws_connect", factory):
                runner = CliRunner()
                result = runner.invoke(cli, ["file", "-f", "99", "read"])

                assert result.exit_code == 0, result.output
                assert factory.connected_urls == [f"{WS}/file-99"]

    @responses.activate
    def test_read_authenticates_before_syncing(self, tmp_path: Path) -> None:
        """The multi-player server closes with 4401 unless the first frame is the auth token."""
        session_file = _make_session_file(tmp_path)
        _add_collab_start(13)
        mock_ws = _mock_room("doc")
        factory = _mock_ws_connect(mock_ws)

        with patch("cli.core.SESSION_FILE", session_file):
            with patch("cli.commands.read.ws_connect", factory):
                runner = CliRunner()
                result = runner.invoke(cli, ["file", "-f", "13", "read"])

        assert result.exit_code == 0, result.output
        assert len(responses.calls) == 1
        start_call = responses.calls[0]
        assert start_call.request.url == f"{SERVER}/files/13/collab/start"
        assert start_call.request.headers["Authorization"] == f"Bearer {ACCESS_TOKEN}"
        first_frame = mock_ws.send.call_args_list[0].args[0]
        assert json.loads(first_frame) == {"type": "auth", "token": COLLAB_TOKEN}

    @responses.activate
    def test_read_reports_rejected_auth(self, tmp_path: Path) -> None:
        session_file = _make_session_file(tmp_path)
        _add_collab_start(13)
        mock_ws = AsyncMock()
        mock_ws.recv = AsyncMock(return_value=json.dumps({"type": "error"}))
        factory = _mock_ws_connect(mock_ws)

        with patch("cli.core.SESSION_FILE", session_file):
            with patch("cli.commands.read.ws_connect", factory):
                runner = CliRunner()
                result = runner.invoke(cli, ["file", "-f", "13", "read"])

        assert result.exit_code != 0
        assert "rejected auth" in result.output
