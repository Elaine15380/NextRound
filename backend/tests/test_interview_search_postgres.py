"""Opt-in real search integration with synthetic input and rolled-back DB."""

import json
import os
import unittest
from types import SimpleNamespace
from uuid import uuid4

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.agents.interview_sources import SourceEvidence, SourcedQuestion, SourcedQuestions
from app.api.deps import get_current_user, get_db_session
from app.api.routes.v1.interview_library import router
from app.api.routes.v1.interview_review import get_review_model
from app.core.config import settings
from app.core.exceptions import AppException
from app.db.base import Base
from app.db.models.interview import InterviewAnswerVersion, InterviewProject, InterviewQuestion, InterviewQuestionSource, InterviewSearchRun, InterviewSession


class FakeModel:
    def with_structured_output(self, schema, *, method):
        return self

    async def ainvoke(self, messages):
        sources = json.loads(messages[1].content)["sources"]
        for index, source in enumerate(sources):
            if source["snippet"].strip():
                return SourcedQuestions(questions=[SourcedQuestion(question="示例问题？", evidence=[SourceEvidence(source_index=index, quote=source["snippet"][:20])])])
        return SourcedQuestions(questions=[])


@unittest.skipUnless(os.getenv("RUN_INTERVIEW_SEARCH_TEST") == "1", "real search is opt-in")
class SearchPostgresTest(unittest.IsolatedAsyncioTestCase):
    async def test_search_confirm_and_reload(self):
        engine = create_async_engine(settings.DATABASE_URL)
        try:
            async with engine.connect() as connection:
                transaction = await connection.begin()
                try:
                    schema = "search_test_" + uuid4().hex
                    await connection.execute(text(f'CREATE SCHEMA "{schema}"'))
                    await connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
                    await connection.execute(text("CREATE TABLE users (id UUID PRIMARY KEY)"))
                    tables = [m.__table__ for m in (InterviewProject, InterviewQuestion, InterviewSession, InterviewAnswerVersion, InterviewSearchRun, InterviewQuestionSource)]
                    await connection.run_sync(lambda conn: Base.metadata.create_all(conn, tables=tables))
                    owner = uuid4()
                    await connection.execute(text("INSERT INTO users (id) VALUES (:id)"), {"id": owner})
                    async with AsyncSession(bind=connection, expire_on_commit=False) as db:
                        project = InterviewProject(user_id=owner, company="Example", position="Product Manager", job_description="synthetic")
                        db.add(project)
                        await db.flush()
                        app = FastAPI()
                        app.include_router(router)

                        async def user(): return SimpleNamespace(id=owner)
                        async def session(): return db
                        async def model(): return FakeModel()
                        async def error(request, exc): return JSONResponse({"detail": exc.message}, status_code=exc.status_code)
                        app.dependency_overrides[get_current_user] = user
                        app.dependency_overrides[get_db_session] = session
                        app.dependency_overrides[get_review_model] = model
                        app.add_exception_handler(AppException, error)
                        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                            prefix = "/interview-library"
                            response = await client.post(f"{prefix}/projects/{project.id}/search-questions")
                            self.assertEqual(response.status_code, 200)
                            run = response.json()
                            self.assertTrue(run["sources"])
                            self.assertTrue(run["questions"]["questions"])
                            confirmed = await client.post(f"{prefix}/search-runs/{run['id']}/confirm", json={"candidate_index": 0, "content": "示例问题？", "category": "通用"})
                            self.assertEqual(confirmed.status_code, 201)
                            result = await client.get(f"{prefix}/questions/{confirmed.json()['id']}/sources")
                            self.assertEqual(result.status_code, 200)
                            self.assertEqual(len(result.json()), 1)
                finally:
                    await transaction.rollback()
        finally:
            await engine.dispose()
