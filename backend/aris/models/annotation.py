"""Annotations: reader highlights in read-only files."""

from sqlalchemy import (
    JSON,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from aris.models.base import Base


class Annotation(Base):
    """A reader's highlight in a read-only file.

    Highlights are private: each person sees only their own. anchor_data holds
    RSM's saved highlight: its id, two points (a block's source position and an
    offset) and the highlighted text.
    """

    __tablename__ = "annotation"
    __table_args__ = (
        Index("ix_annotation_file_id", "file_id"),
        Index("ix_annotation_owner_id", "owner_id"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    # CASCADE on both: an annotation is personal content, removed when either its
    # file or its author's account is deleted.
    file_id = Column(
        Integer, ForeignKey("files.id", ondelete="CASCADE"), nullable=False
    )
    owner_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    color = Column(String, nullable=False, default="yellow")
    anchor_data = Column(JSON, nullable=False)
    selected_text = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    deleted_at = Column(DateTime(timezone=True), nullable=True)

    file = relationship("File", back_populates="annotations")
    owner = relationship("User", back_populates="owned_annotations")
