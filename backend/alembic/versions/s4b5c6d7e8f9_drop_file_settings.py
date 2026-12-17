"""Drop the file_settings table

Studio's settings panel is now RSM's Reading panel. It saves the reader's
choices in the browser under the localStorage key rsm-reading, as the RSM
sidebar does, so the per-file display settings stored on the server are no
longer read or written.

The downgrade recreates the empty table with its RLS policy. The rows are not
restored.

Revision ID: s4b5c6d7e8f9
Revises: r3a4b5c6d7e8
Create Date: 2026-12-17
"""

import sqlalchemy as sa

from alembic import op


revision = "s4b5c6d7e8f9"
down_revision = "r3a4b5c6d7e8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_index(
        "ix_unique_default_settings_per_user",
        table_name="file_settings",
        postgresql_where=sa.text("file_id IS NULL"),
    )
    op.drop_table("file_settings")


def downgrade() -> None:
    op.create_table(
        "file_settings",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("file_id", sa.Integer(), nullable=True),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("background", sa.String(), nullable=False),
        sa.Column("font_size", sa.String(), nullable=False),
        sa.Column("line_height", sa.String(), nullable=False),
        sa.Column("font_family", sa.String(), nullable=False),
        sa.Column("margin_width", sa.String(), nullable=False),
        sa.Column("columns", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=True,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=True,
        ),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["file_id"], ["files.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("file_id", "user_id", name="uq_file_settings_per_user_file"),
    )
    op.create_index(
        "ix_unique_default_settings_per_user",
        "file_settings",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("file_id IS NULL"),
    )
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE file_settings ENABLE ROW LEVEL SECURITY")
        op.execute(
            'CREATE POLICY "file_settings_service_full_access" ON file_settings '
            "FOR ALL TO postgres USING (true) WITH CHECK (true)"
        )
