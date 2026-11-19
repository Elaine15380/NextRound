"""Owner-checked personal interview library operations."""

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import defer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.db.models.interview import InterviewAnswerVersion, InterviewFact, InterviewProject, InterviewQuestion, InterviewResume
from app.repositories import interview_library as repo
from app.schemas.interview_library import AnswerVersionCreate, FactCreate, ProjectCreate, ProjectUpdate, QuestionCreate, QuestionUpdate


class InterviewLibraryService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def list_resumes(self, user_id: UUID, skip: int = 0, limit: int = 50):
        query = (select(InterviewResume).options(defer(InterviewResume.file_data))
                 .where(InterviewResume.user_id == user_id)
                 .order_by(InterviewResume.created_at.desc(), InterviewResume.id.desc())
                 .offset(skip).limit(limit))
        return list((await self.db.execute(query)).scalars().all())

    async def create_resume(self, user_id: UUID, values: dict):
        if values["project_id"] is not None:
            await self.get_project(user_id, values["project_id"])
        return await repo.create(self.db, InterviewResume, user_id, values)

    async def update_resume(self, user_id: UUID, item_id: UUID, data):
        item = await self.require_owned(InterviewResume, user_id, item_id)
        if data.project_id is not None:
            await self.get_project(user_id, data.project_id)
        return await repo.update(self.db, item, data.model_dump())

    async def create_fact(self, user_id: UUID, data: FactCreate):
        return await repo.create(self.db, InterviewFact, user_id, data.model_dump())

    async def list_facts(self, user_id: UUID, skip: int = 0, limit: int = 50):
        return await repo.list_owned(self.db, InterviewFact, user_id, skip=skip, limit=limit)

    async def update_fact(self, user_id: UUID, item_id: UUID, data: FactCreate):
        item = await self.require_owned(InterviewFact, user_id, item_id)
        return await repo.update(self.db, item, data.model_dump())

    async def create_project(self, user_id: UUID, data: ProjectCreate):
        return await repo.create(self.db, InterviewProject, user_id, data.model_dump())

    async def list_projects(self, user_id: UUID, skip: int = 0, limit: int = 50):
        return await repo.list_owned(self.db, InterviewProject, user_id, skip=skip, limit=limit)

    async def get_project(self, user_id: UUID, item_id: UUID):
        return await self.require_owned(InterviewProject, user_id, item_id)

    async def list_project_answers(self, user_id: UUID, project_id: UUID, skip: int = 0, limit: int = 50):
        await self.get_project(user_id, project_id)
        return await repo.list_owned(self.db, InterviewAnswerVersion, user_id, project_id=project_id, skip=skip, limit=limit)

    async def update_project(self, user_id: UUID, item_id: UUID, data: ProjectUpdate):
        item = await self.get_project(user_id, item_id)
        return await repo.update(self.db, item, data.model_dump(exclude_unset=True))

    async def create_question(self, user_id: UUID, data: QuestionCreate):
        return await repo.create(self.db, InterviewQuestion, user_id, data.model_dump())

    async def get_question(self, user_id: UUID, item_id: UUID):
        return await self.require_owned(InterviewQuestion, user_id, item_id)

    async def update_question(self, user_id: UUID, item_id: UUID, data: QuestionUpdate):
        item = await self.get_question(user_id, item_id)
        return await repo.update(self.db, item, data.model_dump(exclude_unset=True))

    async def list_questions(self, user_id: UUID, category: str | None = None, skip: int = 0, limit: int = 50):
        filters = {"category": category} if category is not None else {}
        return await repo.list_owned(self.db, InterviewQuestion, user_id, skip=skip, limit=limit, **filters)

    async def require_owned(self, model: type, user_id: UUID, item_id: UUID):
        item = await repo.get_owned(self.db, model, user_id, item_id)
        if item is None:
            raise NotFoundError(message="记录不存在")
        return item

    async def create_answer(self, user_id: UUID, question_id: UUID, data: AnswerVersionCreate):
        await self.require_owned(InterviewQuestion, user_id, question_id)
        if data.project_id is not None:
            await self.require_owned(InterviewProject, user_id, data.project_id)
        return await repo.create(self.db, InterviewAnswerVersion, user_id, {
            **data.model_dump(), "question_id": question_id,
        })

    async def list_answers(self, user_id: UUID, question_id: UUID, skip: int = 0, limit: int = 50):
        await self.require_owned(InterviewQuestion, user_id, question_id)
        return await repo.list_owned(self.db, InterviewAnswerVersion, user_id, skip=skip, limit=limit, question_id=question_id)

    async def get_answer(self, user_id: UUID, question_id: UUID, answer_id: UUID):
        await self.get_question(user_id, question_id)
        answer = await self.require_owned(InterviewAnswerVersion, user_id, answer_id)
        if answer.question_id != question_id:
            raise NotFoundError(message="记录不存在")
        return answer
