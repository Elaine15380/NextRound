"""Persistence and isolation of personal interview answers."""

import asyncio
import uuid

import pytest
from sqlalchemy import Column, MetaData, Table, Uuid, create_engine
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError
from app.db.base import Base
from app.db.models.interview import InterviewAnswerVersion, InterviewProject, InterviewQuestion, InterviewSession
from app.schemas.interview_library import AnswerVersionCreate, ProjectCreate, ProjectUpdate, QuestionCreate, QuestionUpdate
from app.services.interview_library import InterviewLibraryService


def test_versions_and_owner_isolation():
    async def scenario():
        engine = create_engine("sqlite:///:memory:")
        if "users" not in Base.metadata.tables:
            Table("users", Base.metadata, Column("id", Uuid, primary_key=True))
        metadata = MetaData()
        Table("users", metadata, Column("id", Uuid, primary_key=True))
        for model in (InterviewProject, InterviewQuestion, InterviewSession, InterviewAnswerVersion):
            model.__table__.to_metadata(metadata)
        metadata.create_all(engine)

        class AsyncSessionAdapter:
            def __init__(self, session):
                self.session = session

            def add(self, item):
                self.session.add(item)

            async def flush(self):
                self.session.flush()

            async def refresh(self, item):
                self.session.refresh(item)

            async def execute(self, query):
                return self.session.execute(query)

        with Session(engine, expire_on_commit=False) as session:
            db = AsyncSessionAdapter(session)
            owner, other = uuid.uuid4(), uuid.uuid4()
            service = InterviewLibraryService(db)
            project = await service.create_project(owner, ProjectCreate(company="A公司", position="产品经理", job_description="岗位要求"))
            question = await service.create_question(owner, QuestionCreate(content="请自我介绍", category="通用"))
            await service.update_project(owner, project.id, ProjectUpdate(position="高级产品经理"))
            await service.update_question(owner, question.id, QuestionUpdate(category="自我介绍"))
            first = await service.create_answer(owner, question.id, AnswerVersionCreate(title="基础版", content="基础回答"))
            second = await service.create_answer(owner, question.id, AnswerVersionCreate(title="A公司版", content="岗位回答", project_id=project.id))
            versions = await service.list_answers(owner, question.id)
            assert {item.id for item in versions} == {first.id, second.id}
            assert first.content == "基础回答" and second.project_id == project.id
            project_answers = await service.list_project_answers(owner, project.id)
            assert [item.id for item in project_answers] == [second.id]
            assert len(await service.list_questions(owner, "自我介绍")) == 1
            assert (await service.get_project(owner, project.id)).position == "高级产品经理"
            assert (await service.get_answer(owner, question.id, first.id)).content == "基础回答"
            assert await service.list_projects(other) == []
            with pytest.raises(NotFoundError):
                await service.list_answers(other, question.id)
            own_question = await service.create_question(other, QuestionCreate(content="问题", category="其他"))
            with pytest.raises(NotFoundError):
                await service.update_project(other, project.id, ProjectUpdate(company="其他公司"))
            with pytest.raises(NotFoundError):
                await service.list_project_answers(other, project.id)
            with pytest.raises(NotFoundError):
                await service.get_answer(other, own_question.id, first.id)
            with pytest.raises(NotFoundError):
                await service.create_answer(other, own_question.id, AnswerVersionCreate(title="越权", content="回答", project_id=project.id))
            question_id = question.id
            session.commit()
        with Session(engine) as session:
            saved = await InterviewLibraryService(AsyncSessionAdapter(session)).list_answers(owner, question_id)
            assert {item.title for item in saved} == {"基础版", "A公司版"}
        engine.dispose()

    asyncio.run(asyncio.wait_for(scenario(), timeout=15))
