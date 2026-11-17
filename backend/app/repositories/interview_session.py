"""Atomic updates to the user-confirmed interview record."""

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.db.models.interview import InterviewSession


class InterviewChangedError(AppException):
    message = "面试记录已更改，请刷新后重试"
    code = "INTERVIEW_CHANGED"
    status_code = 409


async def update_if_current(db: AsyncSession, item: InterviewSession, **values):
    version = item.revision
    stmt = (
        update(InterviewSession)
        .where(InterviewSession.id == item.id, InterviewSession.user_id == item.user_id, InterviewSession.revision == version)
        .values(**values, revision=version + 1)
        .execution_options(synchronize_session=False)
    )
    result = await db.execute(stmt)
    if result.rowcount != 1:
        raise InterviewChangedError()
    await db.flush()
    await db.refresh(item)
    return item
