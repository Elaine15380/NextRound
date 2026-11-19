"""HTTP tests for the interview library without external services."""

import unittest
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from httpx import ASGITransport, AsyncClient
from sqlalchemy import Column, MetaData, Table, Uuid, create_engine
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session
from app.api.routes.v1.interview_library import router
from app.api.routes.v1.interview_review import get_review_model
from app.agents.interview_preparation import PreparationQuestions
from app.agents.interview_sources import SourceEvidence, SourcedQuestion, SourcedQuestions
from app.core.exceptions import NotFoundError
from app.db.models.interview import InterviewAnswerVersion, InterviewFact, InterviewProject, InterviewQuestion, InterviewSession, InterviewSearchRun, InterviewQuestionSource, InterviewResume


class SessionAdapter:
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


class InterviewLibraryApiTest(unittest.IsolatedAsyncioTestCase):
    async def test_library_and_ownership(self):
        engine = create_engine("sqlite:///:memory:")
        metadata = MetaData()
        Table("users", metadata, Column("id", Uuid, primary_key=True))
        for model in (InterviewProject, InterviewQuestion, InterviewSession, InterviewAnswerVersion, InterviewFact, InterviewSearchRun, InterviewQuestionSource, InterviewResume):
            model.__table__.to_metadata(metadata)
        metadata.create_all(engine)
        owner, other = uuid4(), uuid4()
        current = SimpleNamespace(id=owner)
        app = FastAPI()
        app.include_router(router)
        class FakeModel:
            def with_structured_output(self, schema, *, method):
                self.schema = schema
                return self

            async def ainvoke(self, messages):
                self.messages = messages
                if self.schema is SourcedQuestions:
                    return SourcedQuestions(questions=[SourcedQuestion(question="如何做需求分析？", evidence=[SourceEvidence(source_index=0, quote="如何做需求分析？")])])
                return PreparationQuestions(questions=["请介绍访谈经历"])

        model = FakeModel()
        app.dependency_overrides[get_review_model] = lambda: model
        app.add_exception_handler(NotFoundError, lambda request, exc: JSONResponse({"detail": exc.message}, status_code=404))
        with Session(engine, expire_on_commit=False) as session:
            app.dependency_overrides[get_current_user] = lambda: current
            app.dependency_overrides[get_db_session] = lambda: SessionAdapter(session)
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                prefix = "/interview-library"
                fact = await client.post(prefix + "/facts", json={"content": "做过访谈"})
                self.assertEqual(fact.status_code, 201)
                fact_id = fact.json()["id"]
                self.assertEqual((await client.put(f"{prefix}/facts/{fact_id}", json={"content": "参与过访谈"})).status_code, 200)
                project = await client.post(prefix + "/projects", json={"company": "A", "position": "产品", "job_description": "JD"})
                self.assertEqual(project.status_code, 201)
                project_id = project.json()["id"]
                upload = await client.post(prefix + "/resumes", data={"title": "产品版", "content": "核对后的简历", "project_id": project_id}, files={"file": ("resume.txt", "原始简历".encode(), "text/plain")})
                self.assertEqual(upload.status_code, 201, upload.text)
                automatic = await client.post(prefix + "/resumes", data={"title": "自动提取版"}, files={"file": ("resume.txt", "简历内容".encode(), "text/plain")})
                self.assertEqual(automatic.status_code, 201, automatic.text)
                self.assertEqual(automatic.json()["content"], "简历内容")
                resume_id = upload.json()["id"]
                self.assertTrue(any(r["project_id"] == project_id for r in (await client.get(prefix + "/resumes")).json()))
                self.assertEqual((await client.get(f"{prefix}/resumes/{resume_id}/file")).json()["base64"], "5Y6f5aeL566A5Y6G")
                self.assertEqual((await client.put(f"{prefix}/resumes/{resume_id}", json={"title": "新版本名称", "content": "校对内容", "project_id": None})).status_code, 200)
                suggestions = await client.post(f"{prefix}/projects/{project_id}/suggest-questions", json={"fact_ids": [fact_id]})
                self.assertEqual(suggestions.json()["questions"], ["请介绍访谈经历"])
                self.assertIn("参与过访谈", model.messages[1].content)
                with_resume = await client.post(f"{prefix}/projects/{project_id}/suggest-questions", json={"fact_ids": [], "resume_id": resume_id})
                self.assertEqual(with_resume.status_code, 200)
                self.assertIn("校对内容", model.messages[1].content)
                async def fake_search(company, position):
                    return [{"url": "https://example.com/interview", "title": "面经", "snippet": "如何做需求分析？"}]

                with patch("app.api.routes.v1.interview_library.search_interview_sources", fake_search):
                    searched = await client.post(f"{prefix}/projects/{project_id}/search-questions")
                self.assertEqual(searched.status_code, 200)
                result = searched.json()
                self.assertEqual(result["questions"]["questions"][0]["matching_source_count"], 1)
                run_id = result["id"]
                saved = await client.post(f"{prefix}/search-runs/{run_id}/confirm", json={"candidate_index": 0, "content": "如何做需求分析？", "category": "岗位"})
                self.assertEqual(saved.status_code, 201)
                saved_question_id = saved.json()["id"]
                sources = await client.get(f"{prefix}/questions/{saved_question_id}/sources")
                self.assertEqual(sources.json()[0]["evidence"], "如何做需求分析？")
                edited = await client.post(f"{prefix}/search-runs/{run_id}/confirm", json={"candidate_index": 0, "content": "为什么想做产品？", "category": "岗位"})
                self.assertEqual((await client.get(f"{prefix}/questions/{edited.json()['id']}/sources")).json(), [])
                self.assertEqual((await client.get(f"{prefix}/projects/{project_id}/search-runs")).status_code, 200)
                question = await client.post(prefix + "/questions", json={"content": "自我介绍", "category": "通用"})
                self.assertEqual(question.status_code, 201)
                question_id = question.json()["id"]
                tagged = await client.patch(f"{prefix}/questions/{question_id}", json={"tags": ["#自我介绍", "产品", "产品"]})
                self.assertEqual(tagged.status_code, 200, tagged.text)
                self.assertEqual(tagged.json()["tags"], ["自我介绍", "产品"])
                imported = await client.post(prefix + "/questions/import", json={"questions": [{"content": "导入问题", "answer": "已有回答", "tags": ["项目"]}]})
                self.assertEqual(imported.status_code, 201, imported.text)
                imported_id = imported.json()[0]["id"]
                self.assertEqual((await client.get(f"{prefix}/questions/{imported_id}/answers")).json()[0]["content"], "已有回答")
                exported = await client.get(prefix + "/questions/export")
                self.assertEqual(exported.status_code, 200)
                self.assertIn("已有回答", exported.json()["markdown"])
                self.assertIn("#项目", exported.json()["markdown"])
                base = f"{prefix}/questions/{question_id}"
                for title in ("基础版", "岗位版"):
                    response = await client.post(base + "/answers", json={"title": title, "content": title, "project_id": project_id})
                    self.assertEqual(response.status_code, 201)
                self.assertEqual(len((await client.get(base + "/answers")).json()), 2)
                project_answers = await client.get(f"{prefix}/projects/{project_id}/answers")
                self.assertEqual(project_answers.status_code, 200)
                self.assertEqual(len(project_answers.json()), 2)
                self.assertEqual((await client.patch(base, json={"category": "自我介绍"})).json()["category"], "自我介绍")
                self.assertEqual((await client.patch(f"{prefix}/projects/{project_id}", json={"company": "B"})).json()["company"], "B")
                self.assertEqual((await client.patch(base, json={"content": None})).status_code, 422)
                current.id = other
                self.assertNotIn("导入问题", (await client.get(prefix + "/questions/export")).json()["markdown"])
                self.assertEqual((await client.patch(f"{prefix}/questions/{imported_id}", json={"tags": ["越权"]})).status_code, 404)
                self.assertEqual((await client.get(prefix + "/resumes")).json(), [])
                self.assertEqual((await client.get(f"{prefix}/resumes/{resume_id}/file")).status_code, 404)
                self.assertEqual((await client.put(f"{prefix}/resumes/{resume_id}", json={"title": "越权", "content": "内容"})).status_code, 404)
                self.assertEqual((await client.post(prefix + "/resumes", data={"title": "越权", "content": "内容", "project_id": project_id}, files={"file": ("resume.txt", b"text", "text/plain")})).status_code, 404)
                self.assertEqual((await client.get(f"{prefix}/search-runs/{run_id}")).status_code, 404)
                self.assertEqual((await client.get(f"{prefix}/questions/{saved_question_id}/sources")).status_code, 404)
                self.assertEqual((await client.post(f"{prefix}/projects/{project_id}/suggest-questions", json={"fact_ids": [fact_id]})).status_code, 404)
                self.assertEqual((await client.get(prefix + "/facts")).json(), [])
                self.assertEqual((await client.put(f"{prefix}/facts/{fact_id}", json={"content": "越权修改"})).status_code, 404)
                self.assertEqual((await client.get(base)).status_code, 404)
                self.assertEqual((await client.get(f"{prefix}/projects/{project_id}/answers")).status_code, 404)
                self.assertEqual((await client.patch(f"{prefix}/projects/{project_id}", json={"company": "C"})).status_code, 404)
                self.assertEqual((await client.get(base + "/answers")).status_code, 404)
        engine.dispose()
