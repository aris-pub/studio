"""Core infrastructure: session management, API client, configuration."""

import asyncio
import json
import os
import sys
from pathlib import Path
from typing import Any

import jwt
import requests
from rich.console import Console

try:
    from dotenv import load_dotenv
except ImportError:
    def load_dotenv(*args: Any, **kwargs: Any) -> None:  # type: ignore[misc]
        pass

console = Console()

SESSION_FILE = Path.home() / ".studio" / "session.json"


def check_environment() -> None:
    """Verify we're running in LOCAL environment only.

    Raises:
        SystemExit: If running in non-LOCAL environment.
    """
    env = os.environ.get("ENV", "LOCAL")
    if env in ("PROD", "CI", "STAGING"):
        console.print("[red]ERROR: studio CLI only works in LOCAL environment.[/red]")
        console.print(f"[red]Current ENV={env}. Refusing to run.[/red]")
        sys.exit(1)


def get_api_base_url() -> str:
    """Get API base URL from .env file.

    Returns:
        API base URL (defaults to http://localhost:8000).
    """
    repo_root = Path(__file__).parent.parent
    env_file = repo_root / ".env"

    if env_file.exists():
        load_dotenv(env_file)

    return os.environ.get("VITE_API_BASE_URL", "http://localhost:8000")


def get_frontend_port() -> int:
    """Get frontend port from .env file.

    Returns:
        Frontend port (defaults to 5173).
    """
    repo_root = Path(__file__).parent.parent
    env_file = repo_root / ".env"

    if env_file.exists():
        load_dotenv(env_file)

    return int(os.environ.get("FRONTEND_PORT", "5173"))


def get_multiplayer_url() -> str:
    """Get Y.js multiplayer WebSocket URL from .env file.

    Returns:
        Multiplayer WebSocket URL (defaults to ws://localhost:1234).
    """
    repo_root = Path(__file__).parent.parent
    env_file = repo_root / ".env"

    if env_file.exists():
        load_dotenv(env_file)

    return os.environ.get("VITE_MULTIPLAYER_URL", "ws://localhost:1234")


def build_room_url(file_id: int) -> str:
    """Build the WebSocket URL for a file's Y.js room.

    The base is the session's "ws" URL (set by `studio login --ws`), else
    VITE_MULTIPLAYER_URL, else localhost. The room name is `file-{id}`, the
    same room the frontend joins.
    """
    session_data = Session().load()
    base = (session_data or {}).get("ws") or get_multiplayer_url()
    return f"{base}/file-{file_id}"


async def authenticate_ws(ws: Any, token: str) -> None:
    """Send the auth frame and wait for the server's ack.

    The multi-player server closes the socket with code 4401 unless the first
    frame is {"type": "auth", "token": <collab token>}.
    """
    await ws.send(json.dumps({"type": "auth", "token": token}))
    raw = await asyncio.wait_for(ws.recv(), timeout=10.0)
    if isinstance(raw, bytes):
        raise RuntimeError("multi-player auth handshake returned binary frame")
    payload = json.loads(raw)
    if payload.get("type") != "auth_ok":
        raise RuntimeError(f"multi-player rejected auth: {payload!r}")


class Session:
    """Manage user session stored in ~/.studio/session.json."""

    def __init__(self) -> None:
        self.file_path = SESSION_FILE
        self.file_path.parent.mkdir(parents=True, exist_ok=True)

    def save(
        self,
        access_token: str,
        refresh_token: str,
        user: dict[str, Any],
        server: str | None = None,
        ws: str | None = None,
    ) -> None:
        """Save session to disk with restricted permissions."""
        data: dict[str, Any] = {
            "access_token": access_token,
            "refresh_token": refresh_token,
            "user": user,
        }
        if server:
            data["server"] = server
        if ws:
            data["ws"] = ws

        self.file_path.write_text(json.dumps(data, indent=2))
        os.chmod(self.file_path, 0o600)

    def load(self) -> dict[str, Any] | None:
        """Load session from disk."""
        if not self.file_path.exists():
            return None

        try:
            data: dict[str, Any] = json.loads(self.file_path.read_text())
            return data
        except (json.JSONDecodeError, OSError):
            return None

    def clear(self) -> None:
        """Delete session file."""
        if self.file_path.exists():
            self.file_path.unlink()

    def is_valid(self) -> bool:
        """Check if session exists and token is not expired."""
        session = self.load()
        if not session:
            return False

        try:
            access_token = session.get("access_token")
            if not access_token:
                return False

            jwt.decode(
                access_token,
                options={"verify_signature": False, "verify_exp": True},
            )
            return True
        except jwt.ExpiredSignatureError:
            return False
        except jwt.DecodeError:
            return False


class StudioAPI:
    """Thin wrapper around RSM Studio API - no business logic."""

    def __init__(self) -> None:
        self.session = Session()
        self.base_url = self._resolve_server()

    def _resolve_server(self) -> str:
        """Resolve API server URL: STUDIO_SERVER env > session > .env > default."""
        env_override = os.environ.get("STUDIO_SERVER")
        if env_override:
            return env_override

        session_data = self.session.load()
        if session_data and session_data.get("server"):
            return session_data["server"]

        return get_api_base_url()

    def _is_token_expired(self, token: str) -> bool:
        """Check if a JWT token is expired without verifying signature."""
        try:
            jwt.decode(token, options={"verify_signature": False, "verify_exp": True})
            return False
        except jwt.ExpiredSignatureError:
            return True
        except jwt.DecodeError:
            return False

    def _refresh_access_token(self, refresh_token: str) -> str | None:
        """Exchange refresh token for a new access token. Returns None on failure."""
        try:
            response = requests.post(
                f"{self.base_url}/refresh",
                json={"refresh_token": refresh_token},
                timeout=10,
            )
            if response.status_code == 200:
                token: str | None = response.json().get("access_token")
                return token
        except (requests.RequestException, ConnectionError):
            pass
        return None

    def _get_headers(self) -> dict[str, str]:
        """Get headers with auth token, auto-refreshing if expired."""
        session_data = self.session.load()
        if not session_data:
            return {}

        access_token = session_data.get("access_token")
        if not access_token:
            return {}

        if self._is_token_expired(access_token):
            refresh_token = session_data.get("refresh_token")
            if not refresh_token:
                console.print("[red]Session expired. Run studio login again.[/red]")
                sys.exit(1)

            new_token = self._refresh_access_token(refresh_token)
            if not new_token:
                console.print("[red]Session expired. Run studio login again.[/red]")
                sys.exit(1)

            self.session.save(
                access_token=new_token,
                refresh_token=refresh_token,
                user=session_data.get("user", {}),
                server=session_data.get("server"),
                ws=session_data.get("ws"),
            )
            access_token = new_token

        return {"Authorization": f"Bearer {access_token}"}

    def start_collab(self, file_id: int) -> str:
        """POST /files/{file_id}/collab/start and return the WebSocket auth token.

        This also starts the backend's Y.js client for the file, so edits are
        saved to the database.
        """
        response = requests.post(
            f"{self.base_url}/files/{file_id}/collab/start",
            headers=self._get_headers(),
            timeout=15,
        )
        response.raise_for_status()
        data = response.json()
        token = data.get("token") if isinstance(data, dict) else None
        if not isinstance(token, str) or not token:
            raise RuntimeError("collab/start did not return a token")
        return token

    def login(self, email: str, password: str) -> dict[str, Any]:
        """POST /login."""
        response = requests.post(
            f"{self.base_url}/login",
            json={"email": email, "password": password},
            timeout=10,
        )
        response.raise_for_status()
        data: dict[str, Any] = response.json()
        return data

    def get_me(self) -> dict[str, Any]:
        """GET /me."""
        response = requests.get(
            f"{self.base_url}/me",
            headers=self._get_headers(),
            timeout=10,
        )
        response.raise_for_status()
        data: dict[str, Any] = response.json()
        return data

    def get_files(self, user_id: int) -> list[dict[str, Any]]:
        """GET /users/{user_id}/files."""
        response = requests.get(
            f"{self.base_url}/users/{user_id}/files",
            headers=self._get_headers(),
            timeout=10,
        )
        response.raise_for_status()
        data: list[dict[str, Any]] = response.json()
        return data

    def get_annotations(self, file_id: int) -> list[dict[str, Any]]:
        """GET /annotations/?file_id={file_id}."""
        response = requests.get(
            f"{self.base_url}/annotations/",
            params={"file_id": file_id},
            headers=self._get_headers(),
            timeout=10,
        )
        response.raise_for_status()
        data: list[dict[str, Any]] = response.json()
        return data

    def delete_annotation(self, annotation_id: int) -> None:
        """DELETE /annotations/{annotation_id} (soft-delete)."""
        response = requests.delete(
            f"{self.base_url}/annotations/{annotation_id}",
            headers=self._get_headers(),
            timeout=10,
        )
        response.raise_for_status()

    def resolve_annotation(self, annotation_id: int) -> None:
        """POST /annotations/{annotation_id}/resolve.

        Resolve is distinct from delete: it marks the thread settled and hidden
        by default but keeps it, so the annotation stays as the record of what
        the agent did.
        """
        response = requests.post(
            f"{self.base_url}/annotations/{annotation_id}/resolve",
            headers=self._get_headers(),
            timeout=10,
        )
        response.raise_for_status()
