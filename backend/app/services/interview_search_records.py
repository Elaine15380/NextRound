"""Persist search snapshots and attach evidence only after user confirmation."""

from uuid import UUID

from app.core.exceptions import BadRequestError
from app.db.models.interview import InterviewProject, InterviewQuestion, InterviewQuestionSource, InterviewSearchRun
from app.repositories import interview_library as repo
from app.schemas.interview_sources import ConfirmSearchQuestion
from app.services.interview_library import InterviewLibraryService


class InterviewSearchRecords:
    def __init__(self, db):
        self.db = db
        self.library = InterviewLibraryService(db)

    async def create_run(self, user_id: UUID, project_id: UUID, sources: list, questions: list):
        return await repo.create(self.db, InterviewSearchRun, user_id, {"project_id": project_id, "sources": sources, "questions": questions})

    async def list_runs(self, user_id: UUID, project_id: UUID, skip: int, limit: int):
        await self.library.require_owned(InterviewProject, user_id, project_id)
        return await repo.list_owned(self.db, InterviewSearchRun, user_id, project_id=project_id, skip=skip, limit=limit)

    async def get_run(self, user_id: UUID, run_id: UUID):
        return await self.library.require_owned(InterviewSearchRun, user_id, run_id)

    async def confirm(self, user_id: UUID, run_id: UUID, data: ConfirmSearchQuestion):
        run = await self.get_run(user_id, run_id)
        if data.candidate_index >= len(run.questions):
            raise BadRequestError(message="候选问题不存在")
        candidate = run.questions[data.candidate_index]
        if data.question_id:
            question = await self.library.get_question(user_id, data.question_id)
        else:
            question = await repo.create(self.db, InterviewQuestion, user_id, {"content": data.content, "category": data.category, "tags": ["面经"], "source": "面经候选（用户确认）", "source_url": None})
        # No model-generated evidence is retained for a different user-edited question.
        if data.content == candidate["question"] == question.content:
            for evidence in candidate["evidence"]:
                await repo.create(self.db, InterviewQuestionSource, user_id, {"question_id": question.id, "search_run_id": run.id, "source_index": evidence["source_index"], "evidence": evidence["quote"]})
        return question

    async def list_sources(self, user_id: UUID, question_id: UUID):
        await self.library.get_question(user_id, question_id)
        records = await repo.list_owned(self.db, InterviewQuestionSource, user_id, question_id=question_id, limit=100)
        result = []
        for record in records:
            run = await self.get_run(user_id, record.search_run_id)
            source = run.sources[record.source_index]
            result.append({"search_run_id": run.id, "project_id": run.project_id, "retrieved_at": run.created_at, **source, "evidence": record.evidence})
        return result
