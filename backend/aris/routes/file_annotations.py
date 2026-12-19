"""Routes for reader highlights (std-vmhn).

A highlight is an annotation row in a read-only file. Each person sees, changes
and removes only their own. anchor_data holds RSM's saved highlight, which the
frontend gives back to RSM to draw.
"""

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, StrictInt, StrictStr
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import current_user, get_db
from ..authorization import PermissionLevel, has_permission
from ..models import Annotation, File, User


router = APIRouter(
    prefix="/annotations", tags=["files", "annotations"], dependencies=[Depends(current_user)]
)

# RSM's five highlight colors.
Color = Literal["yellow", "green", "blue", "pink", "purple"]


class Point(BaseModel):
    src: StrictStr
    offset: StrictInt


class Anchor(BaseModel):
    """RSM's saved highlight. Fields that RSM adds later are kept as they are."""

    model_config = ConfigDict(extra="allow")

    id: StrictStr
    start: Point
    end: Point
    text: StrictStr


class HighlightCreate(BaseModel):
    file_id: int
    color: Color
    anchor_data: Anchor
    selected_text: str


class HighlightUpdate(BaseModel):
    color: Color


class HighlightResponse(BaseModel):
    id: int
    file_id: int
    owner_id: int
    color: str
    anchor_data: dict
    selected_text: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


async def _own(annotation_id: int, user: User, db: AsyncSession) -> Annotation:
    """The caller's own highlight, or 404, also for someone else's."""
    row = (
        await db.execute(
            select(Annotation).where(
                Annotation.id == annotation_id,
                Annotation.owner_id == user.id,
                Annotation.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Highlight not found")
    return row


@router.post("/", response_model=HighlightResponse, status_code=status.HTTP_201_CREATED)
async def create_highlight(
    data: HighlightCreate,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
):
    if not await has_permission(data.file_id, user.id, PermissionLevel.VIEW, db):
        raise HTTPException(status_code=403, detail="View permission required")
    file = await db.get(File, data.file_id)
    if file is None or file.deleted_at is not None:
        raise HTTPException(status_code=404, detail="File not found")
    if not file.read_only:
        raise HTTPException(status_code=409, detail="Highlights exist only in read-only files")
    row = Annotation(
        file_id=data.file_id,
        owner_id=user.id,
        color=data.color,
        anchor_data=data.anchor_data.model_dump(),
        selected_text=data.selected_text,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


@router.get("/", response_model=list[HighlightResponse])
async def list_highlights(
    file_id: int,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
):
    """The caller's own highlights in a file, oldest first."""
    if not await has_permission(file_id, user.id, PermissionLevel.VIEW, db):
        raise HTTPException(status_code=403, detail="View permission required")
    rows = await db.execute(
        select(Annotation)
        .where(
            Annotation.file_id == file_id,
            Annotation.owner_id == user.id,
            Annotation.deleted_at.is_(None),
        )
        .order_by(Annotation.id)
    )
    return rows.scalars().all()


@router.get("/count")
async def count_highlights(
    file_id: int,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
):
    """How many highlights a file has, everyone's (Owner only).

    The owner sees this number before switching the file back to editable,
    which deletes them all.
    """
    if not await has_permission(file_id, user.id, PermissionLevel.MANAGE, db):
        raise HTTPException(status_code=403, detail="Owner permission required")
    count = await db.scalar(
        select(func.count())
        .select_from(Annotation)
        .where(Annotation.file_id == file_id, Annotation.deleted_at.is_(None))
    )
    return {"count": count}


@router.put("/{annotation_id}", response_model=HighlightResponse)
async def recolor_highlight(
    annotation_id: int,
    data: HighlightUpdate,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
):
    row = await _own(annotation_id, user, db)
    row.color = data.color  # type: ignore[assignment]
    await db.commit()
    await db.refresh(row)
    return row


@router.delete("/{annotation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_highlight(
    annotation_id: int,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_db),
):
    row = await _own(annotation_id, user, db)
    await db.delete(row)
    await db.commit()
