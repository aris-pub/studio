import asyncio
from datetime import UTC, datetime
from typing import Any, Optional

import rsm
from sqlalchemy import select
from sqlalchemy.engine import Result
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import Annotation, File, FileStatus, file_tags
from .utils import extract_section, extract_title


async def get_files(db: AsyncSession):
    """Retrieve all non-deleted files with their extracted titles.

    Parameters
    ----------
    db : AsyncSession
        SQLAlchemy async database session.

    Returns
    -------
    list of File
        List of File objects with title attribute populated from RSM content.

    Notes
    -----
    Titles are extracted asynchronously from RSM source content using
    extract_title and assigned to each file object's title attribute.
    """
    result: Result[Any] = await db.execute(select(File).where(File.deleted_at.is_(None)))
    files = result.scalars().all()
    titles = await asyncio.gather(*(extract_title(f) for f in files))
    for file, title in zip(files, titles):
        file.title = title
    return files


async def get_file(file_id: int, db: AsyncSession):
    """Retrieve a single file by ID with extracted title.

    Parameters
    ----------
    file_id : int
        The unique identifier of the file to retrieve.
    db : AsyncSession
        SQLAlchemy async database session.

    Returns
    -------
    File or None
        File object with title attribute if found and not deleted, None otherwise.

    Notes
    -----
    The title is extracted from RSM source content and assigned to the
    file object's title attribute before returning.
    """
    result: Result[Any] = await db.execute(select(File).where(File.id == file_id, File.deleted_at.is_(None)))
    file = result.scalars().first()
    if file:
        file.title = await extract_title(file)
    return file


async def get_file_title(file_id: int, db: AsyncSession) -> Optional[str]:
    """The file's title, manual if set otherwise extracted from the RSM source.

    Returns None if the file does not exist or is deleted. get_file already
    filters deleted files and sets the extracted title, so this reads it off
    that. Added in std-g6rtr0 for direct crud reads.
    """
    file = await get_file(file_id, db)
    return file.title if file else None


async def get_file_html(file_id: int, db: AsyncSession):
    """Retrieve rendered HTML for a file's RSM content.

    Parameters
    ----------
    file_id : int
        The unique identifier of the file to render.
    db : AsyncSession
        SQLAlchemy async database session.

    Returns
    -------
    str or None
        Rendered HTML string with handrails enabled, None if file not found.

    Notes
    -----
    Uses the rsm.render() function with handrails=True for enhanced navigation.
    Only retrieves the source field from the database for efficiency.
    """
    result: Result[Any] = await db.execute(
        select(File.source).where(File.id == file_id, File.deleted_at.is_(None))
    )
    source = result.scalars().first()
    if not source:
        return None

    return rsm.render(source, handrails=True)


async def create_file(
    source: str,
    owner_id: int,
    title: str = "",
    abstract: str = "",
    db: Optional[AsyncSession] = None,
    read_only: bool = False,
):
    """Create a new file with RSM source content.

    Parameters
    ----------
    source : str
        RSM source content for the file.
    owner_id : int
        User ID of the file owner.
    title : str, optional
        Explicit title for the file (default: empty string).
    abstract : str, optional
        Abstract/summary of the file content (default: empty string).
    db : AsyncSession, optional
        SQLAlchemy async database session.
    read_only : bool, optional
        Whether the file starts read-only (default: False).

    Returns
    -------
    File
        The newly created file object with timestamps set.

    Notes
    -----
    Sets status to DRAFT by default and timestamps created_at and last_edited_at
    to current UTC time. Commits the transaction and refreshes the object.
    """
    file = File(
        title=title,
        abstract=abstract,
        owner_id=owner_id,
        source=source,
        status=FileStatus.DRAFT,
        read_only=read_only,
    )
    if db is None:
        raise ValueError("Database session is required")
    
    now = datetime.now(UTC)
    file.created_at = now
    file.last_edited_at = now
    db.add(file)
    await db.commit()
    await db.refresh(file)

    # Create OWNER permission for the file creator
    from ..models import FileRole
    from .permissions import create_permission
    await create_permission(
        file_id=file.id,  # type: ignore[arg-type]
        user_id=owner_id,
        role=FileRole.OWNER,
        granted_by=owner_id,
        db=db,
    )

    return file


async def update_file(
    file_id: int,
    title: str,
    source: Optional[str],
    db: AsyncSession,
    abstract: Optional[str] = None,
):
    """Update an existing file's title, source, and optionally abstract.

    Parameters
    ----------
    file_id : int
        The unique identifier of the file to update.
    title : str
        New title for the file.
    source : str, optional
        New RSM source content for the file. Left unchanged when None. When
        the file has stored CRDT state (``ydoc_state``), it is edited to match,
        because the next room load restores the document from that state and
        would otherwise bring the old text back.
    db : AsyncSession
        SQLAlchemy async database session.
    abstract : str, optional
        New abstract. Left unchanged when None.

    Returns
    -------
    File or None
        The updated file object if found, None if file doesn't exist.

    Notes
    -----
    Updates last_edited_at to current UTC time. Commits the transaction
    and refreshes the object before returning.
    """
    file = await get_file(file_id, db)
    if not file:
        return None

    if source is not None:
        # Imported here because aris.collaboration imports aris.deps, which
        # imports this module.
        from ..collaboration.yjs_client import ydoc_state_with_text

        # A backend client may have saved since this session loaded the row.
        await db.refresh(file, ["ydoc_state"])
        file.source = source
        if file.ydoc_state is not None:
            file.ydoc_state = ydoc_state_with_text(bytes(file.ydoc_state), source)
    file.title = title
    if abstract is not None:
        file.abstract = abstract
    file.last_edited_at = datetime.now(UTC)
    await db.commit()
    await db.refresh(file)
    return file


async def set_read_only(file_id: int, read_only: bool, db: AsyncSession):
    """Set a file's read-only switch.

    Returns
    -------
    File or None
        The updated file, or None if it doesn't exist.
    """
    file = await get_file(file_id, db)
    if not file:
        return None
    file.read_only = read_only
    await db.commit()
    await db.refresh(file)
    return file


async def soft_delete_file(file_id: int, db: AsyncSession, deleted_by: int | None = None):
    """Soft delete a file by setting deleted_at timestamp.

    Parameters
    ----------
    file_id : int
        The unique identifier of the file to delete.
    db : AsyncSession
        SQLAlchemy async database session.
    deleted_by : int | None
        User id of the actor performing the delete, recorded for attribution.

    Returns
    -------
    dict or None
        Success message dictionary if file found, None if file doesn't exist.

    Notes
    -----
    Sets the deleted_at field to current UTC timestamp instead of actually
    deleting the record. This preserves data integrity and allows for recovery.
    """
    file = await get_file(file_id, db)
    if not file:
        return None
    file.deleted_at = datetime.now(UTC)
    file.deleted_by = deleted_by
    await db.commit()
    return {"message": f"File {file_id} soft deleted"}


async def duplicate_file(file_id: int, owner_id: int, db: AsyncSession, editable: bool = False):
    """Create a duplicate copy of an existing file with all its tags.

    Parameters
    ----------
    file_id : int
        The unique identifier of the file to duplicate.
    owner_id : int
        User who owns the copy. Anyone with view access can duplicate, so this
        is the requesting user and not the owner of the original.
    db : AsyncSession
        SQLAlchemy async database session.

    Returns
    -------
    File
        The newly created duplicate file object.

    Raises
    ------
    ValueError
        If the original file is not found or has been deleted.

    Notes
    -----
    Creates a copy with '(Copy)' appended to the title and copies all
    associated tags. Sets last_edited_at to current time for the new file.
    Unless editable is True, the copy keeps the original's read-only switch
    and gets owner_id's own highlights. Other people's highlights are private
    to them, and they are not on the copy. An editable copy has no highlights,
    because highlights exist only in read-only files.
    """
    # Direct query for the raw stored title and abstract. get_file replaces the
    # title with the RSM-extracted one, and the copy must preserve exactly what
    # was stored, including the abstract.
    result: Result[Any] = await db.execute(
        select(File).where(File.id == file_id, File.deleted_at.is_(None))
    )
    original = result.scalars().first()
    if not original:
        raise ValueError("File not found")

    new_file = File(
        title=f"{original.title or 'Untitled'} (Copy)",
        abstract=original.abstract,
        source=original.source,
        owner_id=owner_id,
        read_only=False if editable else original.read_only,
        last_edited_at=datetime.now(UTC),
    )
    db.add(new_file)
    await db.flush()

    if new_file.read_only:
        highlights = await db.execute(
            select(Annotation).where(
                Annotation.file_id == file_id,
                Annotation.owner_id == owner_id,
                Annotation.deleted_at.is_(None),
            )
        )
        for h in highlights.scalars():
            db.add(
                Annotation(
                    file_id=new_file.id,
                    owner_id=owner_id,
                    color=h.color,
                    anchor_data=h.anchor_data,
                    selected_text=h.selected_text,
                )
            )

    tag_ids: Any = (
        await db.execute(file_tags.select().where(file_tags.c.file_id == file_id))
    ).fetchall()
    if tag_ids:
        await db.execute(
            file_tags.insert(),
            [{"file_id": new_file.id, "tag_id": tag.tag_id} for tag in tag_ids],
        )
    await db.commit()

    return new_file


async def get_file_section(
    file_id: int, section_name: str, db: AsyncSession, handrails: bool = True
):
    """Extract and render a specific section from a file's RSM content.

    Parameters
    ----------
    file_id : int
        The unique identifier of the file.
    section_name : str
        Name of the section to extract (e.g., 'minimap', 'abstract').
    db : AsyncSession
        SQLAlchemy async database session.
    handrails : bool, optional
        Whether to enable handrails in the rendered output (default: True).

    Returns
    -------
    str
        Rendered HTML for the section, empty string if section not found.

    Raises
    ------
    ValueError
        If the file is not found.

    Notes
    -----
    Uses extract_section utility to parse RSM content and extract the
    specified section before rendering to HTML.
    """
    result: Result[Any] = await db.execute(select(File).where(File.id == file_id))
    file = result.scalars().first()
    if not file:
        raise ValueError(f"File {file_id} not found")
    html = await extract_section(file, section_name, handrails)
    return html or ""
