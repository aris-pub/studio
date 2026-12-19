"""Read-only files, and annotations that hold reader highlights

files.read_only marks a file whose source no one can change. Readers can
highlight a read-only file, and each highlight is an annotation row whose
anchor_data holds RSM's saved highlight.

Notes and comments are removed, so annotation_message goes, and so do the
annotation columns that only comments used (visibility, resolved_at,
resolved_by) and the user setting drawer_default_annotations. Highlights exist
only in read-only files, and no file is read-only before this migration, so the
existing annotation rows (anchored the old way) are deleted.

The downgrade recreates the dropped table and columns empty. The deleted rows
are not restored.

Revision ID: t5c6d7e8f9a0
Revises: s4b5c6d7e8f9
Create Date: 2026-12-19
"""

import sqlalchemy as sa

from alembic import op


revision = "t5c6d7e8f9a0"
down_revision = "s4b5c6d7e8f9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "files",
        sa.Column("read_only", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.execute("DELETE FROM annotation")
    op.drop_index("ix_annotation_message_owner_id", table_name="annotation_message")
    op.drop_index("ix_annotation_message_annotation_id", table_name="annotation_message")
    op.drop_table("annotation_message")
    op.drop_constraint("fk_annotation_resolved_by_users", "annotation", type_="foreignkey")
    op.drop_column("annotation", "resolved_by")
    op.drop_column("annotation", "resolved_at")
    op.drop_column("annotation", "visibility")
    sa.Enum(name="annotationvisibility").drop(op.get_bind(), checkfirst=True)
    op.drop_column("user_settings", "drawer_default_annotations")


def downgrade() -> None:
    op.add_column(
        "user_settings",
        sa.Column(
            "drawer_default_annotations", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )
    visibility = sa.Enum("PRIVATE", "SHARED", name="annotationvisibility")
    visibility.create(op.get_bind(), checkfirst=True)
    op.add_column(
        "annotation",
        sa.Column("visibility", visibility, server_default="PRIVATE", nullable=False),
    )
    op.add_column("annotation", sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("annotation", sa.Column("resolved_by", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_annotation_resolved_by_users",
        "annotation",
        "users",
        ["resolved_by"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_table(
        "annotation_message",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("annotation_id", sa.Integer(), nullable=False),
        sa.Column("owner_id", sa.Integer(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=True,
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["annotation_id"], ["annotation.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["owner_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_annotation_message_annotation_id", "annotation_message", ["annotation_id"]
    )
    op.create_index("ix_annotation_message_owner_id", "annotation_message", ["owner_id"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE annotation_message ENABLE ROW LEVEL SECURITY")
        op.execute(
            'CREATE POLICY "annotation_message_service_full_access" ON annotation_message '
            "FOR ALL TO postgres USING (true) WITH CHECK (true)"
        )
    op.drop_column("files", "read_only")
