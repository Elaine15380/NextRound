"""Workflow for saved transcripts, confirmation and interview reviews."""

from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.interview_session import extract_transcript, review_session
from app.core.exceptions import BadRequestError
from app.db.models.interview import InterviewProject, InterviewQuestion, InterviewSession, InterviewSessionHistory
from app.repositories import interview_library as repo
from app.repositories.interview_session import InterviewChangedError, update_if_current
from app.schemas.interview_library import AnswerVersionCreate
from app.schemas.interview_session import ConfirmedPairToLibrary, ConfirmPairs, SessionCreate
from app.services.interview_library import InterviewLibraryService


class InterviewSessionService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.library = InterviewLibraryService(db)

    async def create(self, user_id: UUID, data: SessionCreate):
        await self.library.require_owned(InterviewProject, user_id, data.project_id)
        return await repo.create(self.db, InterviewSession, user_id, data.model_dump())

    async def get(self, user_id: UUID, session_id: UUID):
        return await self.library.require_owned(InterviewSession, user_id, session_id)

    async def list(self, user_id: UUID, project_id: UUID, skip: int, limit: int):
        await self.library.require_owned(InterviewProject, user_id, project_id)
        return await repo.list_owned(self.db, InterviewSession, user_id, project_id=project_id, skip=skip, limit=limit)

    async def extract(self, user_id: UUID, session_id: UUID, model: Any):
        item = await self.get(user_id, session_id)
        draft = await extract_transcript(model, item.raw_transcript)
        # A new draft never overwrites confirmed answers or their review.
        return await update_if_current(self.db, item, draft_pairs=[p.model_dump() for p in draft.pairs])

    async def confirm(self, user_id: UUID, session_id: UUID, data: ConfirmPairs):
        item = await self.get(user_id, session_id)
        if item.revision != data.expected_revision:
            raise InterviewChangedError()
        previous = {"session_id": item.id, "revision": item.revision, "confirmed_pairs": item.confirmed_pairs, "review_result": item.review_result}
        updated = await update_if_current(self.db, item, confirmed_pairs=[p.model_dump() for p in data.pairs], review_result=None)
        if previous["confirmed_pairs"] is not None or previous["review_result"] is not None:
            await repo.create(self.db, InterviewSessionHistory, user_id, previous)
        return updated

    async def review(self, user_id: UUID, session_id: UUID, model: Any):
        item = await self.get(user_id, session_id)
        if not item.confirmed_pairs:
            raise BadRequestError(message="请先确认面试问答")
        project = await self.library.get_project(user_id, item.project_id)
        result = await review_session(model, project.job_description, item.confirmed_pairs)
        previous = {"session_id": item.id, "revision": item.revision, "confirmed_pairs": item.confirmed_pairs, "review_result": item.review_result}
        updated = await update_if_current(self.db, item, review_result=result.model_dump())
        if previous["review_result"] is not None:
            await repo.create(self.db, InterviewSessionHistory, user_id, previous)
        return updated

    async def history(self, user_id: UUID, session_id: UUID, skip: int, limit: int):
        await self.get(user_id, session_id)
        return await repo.list_owned(self.db, InterviewSessionHistory, user_id, session_id=session_id, skip=skip, limit=limit)

    async def save_pair(self, user_id: UUID, session_id: UUID, data: ConfirmedPairToLibrary):
        item = await self.get(user_id, session_id)
        if item.revision != data.expected_revision:
            raise InterviewChangedError()
        if not item.confirmed_pairs or data.pair_index >= len(item.confirmed_pairs):
            raise BadRequestError(message="请选择已确认的问答")
        pair = item.confirmed_pairs[data.pair_index]
        if not pair["question"].strip() or not pair["answer"].strip():
            raise BadRequestError(message="保存前请补充问题和回答")
        # Atomic revision claim prevents saving a stale interpretation concurrently.
        await update_if_current(self.db, item)
        if data.question_id:
            question = await self.library.get_question(user_id, data.question_id)
        else:
            question = await repo.create(self.db, InterviewQuestion, user_id, {
                "content": pair["question"], "category": data.category, "source": "面试复盘", "source_url": None,
            })
        answer = await self.library.create_answer(user_id, question.id, AnswerVersionCreate(
            title=data.title, content=pair["answer"], project_id=item.project_id,
        ))
        await repo.update(self.db, answer, {"source_session_id": item.id, "source_pair_index": data.pair_index, "source_pair_snapshot": pair})
        return {"question_id": question.id, "answer_id": answer.id}
