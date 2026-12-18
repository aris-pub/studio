"""Tests for private render endpoint with asset resolver."""

from httpx import AsyncClient
from sqlalchemy import text

from aris.crud.file import create_file
from aris.crud.permissions import create_permission
from aris.models import FileAsset, FileRole


class TestRenderPrivate:
    """Test private render endpoint functionality."""

    async def test_render_private_requires_auth(self, client: AsyncClient):
        """Test that private render endpoint requires authentication."""
        response = await client.post(
            "/render/private",
            json={"source": " test ", "file_id": 1}
        )
        assert response.status_code == 401

    async def test_render_private_with_auth_no_assets(self, client: AsyncClient, authenticated_user, db_session):
        """Test private render with authenticated user but no assets."""
        headers = {"Authorization": f"Bearer {authenticated_user['token']}"}

        file = await create_file(
            source="test ", owner_id=authenticated_user['user_id'], db=db_session
        )

        response = await client.post(
            "/render/private",
            json={"source": " test content ", "file_id": file.id},
            headers=headers
        )

        assert response.status_code == 200
        assert "test content" in response.json()["body"]

    async def test_render_private_returns_the_preview_with_the_sidebar(
        self, client: AsyncClient, authenticated_user, db_session
    ):
        """The editor's preview is rendered like the paper's own preview: with
        RSM's sidebar, with the source offsets that annotations need, and
        without the hidden copy of the source."""
        headers = {"Authorization": f"Bearer {authenticated_user['token']}"}
        file = await create_file(
            source="test ", owner_id=authenticated_user['user_id'], db=db_session
        )
        response = await client.post(
            "/render/private",
            json={"source": "# Title\n\nSome text.\n", "file_id": file.id},
            headers=headers,
        )
        assert response.status_code == 200
        preview = response.json()
        assert set(preview) == {"head", "body", "init_script"}
        assert "proof-rail" in preview["body"]
        assert "data-source-start=" in preview["body"]
        assert '<div class="rsm-source hide">' not in preview["body"]

    async def test_render_private_with_assets(self, client: AsyncClient, authenticated_user, db_session):
        """Test private render with assets available."""
        headers = {"Authorization": f"Bearer {authenticated_user['token']}"}

        # Create a file first (grants the creator an OWNER permission row)
        file = await create_file(
            source="test ", owner_id=authenticated_user['user_id'], db=db_session
        )

        # Create a file asset
        asset = FileAsset(
            filename="test_figure.html",
            mime_type="text/html",
            content="<div class='test-figure'>Test Figure Content</div>",
            file_id=file.id,
            owner_id=authenticated_user['user_id']
        )
        db_session.add(asset)
        await db_session.commit()

        rsm_source = """
:figure:{
   :path: test_figure.html
}
::
"""

        response = await client.post(
            "/render/private",
            json={"source": rsm_source, "file_id": file.id},
            headers=headers
        )

        assert response.status_code == 200
        assert "Test Figure Content" in response.json()["body"]

    async def test_render_private_missing_file_id(self, client: AsyncClient, authenticated_user):
        """Test private render endpoint requires file_id."""
        headers = {"Authorization": f"Bearer {authenticated_user['token']}"}

        response = await client.post(
            "/render/private",
            json={"source": " test "},
            headers=headers
        )

        assert response.status_code == 422

    async def test_render_private_vs_public_behavior(self, client: AsyncClient, authenticated_user, db_session):
        """Test that private endpoint can access assets while public cannot."""
        headers = {"Authorization": f"Bearer {authenticated_user['token']}"}

        # Create a file first (grants the creator an OWNER permission row)
        file = await create_file(
            source="test ", owner_id=authenticated_user['user_id'], db=db_session
        )

        # Create a file asset
        asset = FileAsset(
            filename="private_asset.html",
            mime_type="text/html",
            content="<div>Private Asset</div>",
            file_id=file.id,
            owner_id=authenticated_user['user_id']
        )
        db_session.add(asset)
        await db_session.commit()

        rsm_source = """
:figure:{
  :path: private_asset.html
}
::
"""

        # Public endpoint - should fail to find asset
        public_response = await client.post(
            "/render",
            json={"source": rsm_source}
        )
        assert public_response.status_code == 200
        public_html = public_response.json()
        assert "Private Asset" not in public_html

        # Private endpoint - should find and embed asset
        private_response = await client.post(
            "/render/private",
            json={"source": rsm_source, "file_id": file.id},
            headers=headers
        )
        assert private_response.status_code == 200
        assert "Private Asset" in private_response.json()["body"]

    async def test_render_private_does_not_write_source(
        self, client: AsyncClient, authenticated_user, db_session
    ):
        """The render endpoint must NOT persist source. Y.js owns writes.

        Regression test for std-83utdw: previously this endpoint UPDATE'd
        files.source, allowing anyone authenticated to overwrite any file.
        """
        headers = {"Authorization": f"Bearer {authenticated_user['token']}"}

        file = await create_file(
            source="original source", owner_id=authenticated_user['user_id'], db=db_session
        )
        file_id = file.id

        response = await client.post(
            "/render/private",
            json={"source": "attempted overwrite", "file_id": file_id},
            headers=headers,
        )
        assert response.status_code == 200

        result = await db_session.execute(
            text("SELECT source FROM files WHERE id = :file_id"),
            {"file_id": file_id},
        )
        row = result.fetchone()
        assert row is not None
        assert row[0] == "original source"

    async def test_render_private_cannot_overwrite_other_users_source(
        self,
        client: AsyncClient,
        authenticated_user,
        second_authenticated_user,
        db_session,
    ):
        """A non-owner cannot mutate another user's file via /render/private.

        Regression test for std-83utdw: the endpoint used to UPDATE
        files.source for any authenticated caller, regardless of permissions.
        """
        file = await create_file(
            source="owner content", owner_id=authenticated_user['user_id'], db=db_session
        )
        file_id = file.id

        attacker_headers = {
            "Authorization": f"Bearer {second_authenticated_user['token']}"
        }
        await client.post(
            "/render/private",
            json={"source": "MALICIOUS REPLACEMENT", "file_id": file_id},
            headers=attacker_headers,
        )

        result = await db_session.execute(
            text("SELECT source FROM files WHERE id = :file_id"),
            {"file_id": file_id},
        )
        row = result.fetchone()
        assert row is not None
        assert row[0] == "owner content"

    async def test_render_private_forbidden_without_access(
        self,
        client: AsyncClient,
        authenticated_user,
        second_authenticated_user,
        db_session,
    ):
        """A non-owner without any permission cannot read another user's assets.

        Regression test: /render/private resolved ALL of the target file's
        private assets into the returned HTML with no permission check, so any
        authenticated caller could pass another user's file_id and receive their
        private assets (IDOR / cross-user asset disclosure). A caller WITH view
        access still gets a 200 with the asset embedded.
        """
        file = await create_file(
            source="owner content", owner_id=authenticated_user['user_id'], db=db_session
        )

        asset = FileAsset(
            filename="secret_asset.html",
            mime_type="text/html",
            content="<div>Secret Asset</div>",
            file_id=file.id,
            owner_id=authenticated_user['user_id'],
        )
        db_session.add(asset)
        await db_session.commit()

        rsm_source = """
:figure:{
  :path: secret_asset.html
}
::
"""

        attacker_headers = {
            "Authorization": f"Bearer {second_authenticated_user['token']}"
        }

        # No permission -> 403, and no asset content leaks.
        forbidden = await client.post(
            "/render/private",
            json={"source": rsm_source, "file_id": file.id},
            headers=attacker_headers,
        )
        assert forbidden.status_code == 403
        assert "Secret Asset" not in forbidden.text

        # Grant VIEW (COMMENTER) access -> 200 with the asset embedded.
        await create_permission(
            file_id=file.id,
            user_id=second_authenticated_user['user_id'],
            role=FileRole.COMMENTER,
            granted_by=authenticated_user['user_id'],
            db=db_session,
        )

        allowed = await client.post(
            "/render/private",
            json={"source": rsm_source, "file_id": file.id},
            headers=attacker_headers,
        )
        assert allowed.status_code == 200
        assert "Secret Asset" in allowed.json()["body"]
