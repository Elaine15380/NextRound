"""Whole-interview review workflow with a simulated model and SQLite."""

import unittest
from types import SimpleNamespace
from uuid import UUID, uuid4

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from httpx import ASGITransport, AsyncClient
from sqlalchemy import Column, MetaData, Table, Uuid, create_engine, select
from sqlalchemy.orm import Session

from app.agents.interview_session import SessionReview, TranscriptDraft
from app.api.deps import get_current_user, get_db_session
from app.api.routes.v1.interview_review import get_review_model
from app.api.routes.v1.interview_sessions import _extraction_failure, router
from app.core.exceptions import AppException
from app.db.models.interview import InterviewAnswerVersion, InterviewMaterial, InterviewProject, InterviewProjectImage, InterviewQuestion, InterviewResume, InterviewResumeProject, InterviewSession, InterviewSessionHistory


class ExtractionErrorTest(unittest.TestCase):
    def test_error_classification_does_not_expose_exception_text(self):
        class APITimeoutError(Exception):
            pass

        self.assertIn("超时", _extraction_failure(APITimeoutError("private transcript")))
        self.assertNotIn("private transcript", _extraction_failure(ValueError("private transcript")))


class Adapter:
    def __init__(self, session):
        self.session = session

    def add(self, value):
        self.session.add(value)

    async def flush(self):
        self.session.flush()

    async def refresh(self, value):
        self.session.refresh(value)

    async def execute(self, statement):
        return self.session.execute(statement)


class FakeModel:
    def with_structured_output(self, schema, *, method):
        self.schema = schema
        return self

    async def ainvoke(self, messages):
        if self.schema is TranscriptDraft:
            return TranscriptDraft(pairs=[{
                "question": "做过什么？", "answer": "做过访谈。",
                "source_excerpt": "并非原文", "uncertainty": "说话人不确定",
            }])
        assert self.schema is SessionReview
        return SessionReview(summary="完成了一次问答", strengths=[], improvements=[{
            "pair_index": 0, "observation": "提到了访谈", "suggestion": "补充确认过的细节",
        }], missing_information=[])


class InterviewSessionTest(unittest.IsolatedAsyncioTestCase):
    async def test_full_workflow_and_isolation(self):
        engine = create_engine("sqlite:///:memory:")
        metadata = MetaData()
        Table("users", metadata, Column("id", Uuid, primary_key=True))
        for model in (
            InterviewProject, InterviewProjectImage, InterviewQuestion, InterviewAnswerVersion,
            InterviewSession, InterviewSessionHistory, InterviewMaterial, InterviewResume,
            InterviewResumeProject,
        ):
            model.__table__.to_metadata(metadata)
        metadata.create_all(engine)
        owner, other = uuid4(), uuid4()
        user = SimpleNamespace(id=owner)
        app = FastAPI()
        app.include_router(router)
        async def handle_error(request, exc):
            return JSONResponse({"detail": exc.message}, status_code=exc.status_code)

        app.add_exception_handler(AppException, handle_error)
        async def current_user():
            return user

        async def model():
            return FakeModel()

        app.dependency_overrides[get_current_user] = current_user
        app.dependency_overrides[get_review_model] = model
        with Session(engine, expire_on_commit=False) as db:
            project = InterviewProject(user_id=owner, company="公司", position="岗位", job_description="JD")
            db.add(project)
            db.flush()
            async def session():
                return Adapter(db)

            app.dependency_overrides[get_db_session] = session
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                base = "/interview-sessions"
                raw = "面试官：做过什么？\n我：做过访谈。"
                created = await client.post(base, json={"project_id": str(project.id), "title": "一面", "raw_transcript": raw})
                self.assertEqual(created.status_code, 201)
                url = base + "/" + created.json()["id"]
                self.assertEqual((await client.post(url + "/review")).status_code, 400)
                extracted = (await client.post(url + "/extract")).json()
                self.assertEqual(extracted["raw_transcript"], raw)
                self.assertIn("原文引用无法核实", extracted["draft_pairs"][0]["uncertainty"])
                self.assertTrue(extracted["draft_pending"])
                pair = {"question": "做过什么？", "answer": "做过访谈。", "source_excerpt": raw, "uncertainty": ""}
                confirmed = await client.put(url + "/confirmed-pairs", json={"pairs": [pair], "expected_revision": extracted["revision"]})
                self.assertEqual(confirmed.status_code, 200)
                self.assertFalse(confirmed.json()["draft_pending"])
                reviewed = await client.post(url + "/review")
                self.assertEqual(reviewed.status_code, 200)
                self.assertEqual(reviewed.json()["review_result"]["improvements"][0]["pair_index"], 0)
                stale = await client.put(url + "/confirmed-pairs", json={"pairs": [pair], "expected_revision": extracted["revision"]})
                self.assertEqual(stale.status_code, 409)
                saved = await client.post(url + "/save-pair", json={"pair_index": 0, "expected_revision": reviewed.json()["revision"], "category": "经历", "title": "一面版"})
                self.assertEqual(saved.status_code, 201)
                answer = db.get(InterviewAnswerVersion, UUID(saved.json()["answer_id"]))
                self.assertEqual(answer.source_pair_snapshot, pair)
                self.assertEqual(str(answer.source_session_id), created.json()["id"])
                response = await client.get(url)
                version2 = await client.post(url + "/save-pair", json={"pair_index": 0, "expected_revision": response.json()["revision"], "category": "经历", "title": "另一个版本", "question_id": saved.json()["question_id"]})
                self.assertEqual(version2.status_code, 201)
                self.assertEqual(version2.json()["question_id"], saved.json()["question_id"])
                response = await client.get(url)
                revised = await client.put(url + "/confirmed-pairs", json={"pairs": [pair], "expected_revision": response.json()["revision"]})
                self.assertIsNone(revised.json()["review_result"])
                history = await client.get(url + "/history")
                self.assertEqual(history.status_code, 200)
                self.assertEqual(history.json()[0]["review_result"]["summary"], "完成了一次问答")
                # An explicit link is persisted independently of saved answer versions.
                question = InterviewQuestion(user_id=owner, content="另一个问题", category="经历", source="测试")
                private_question = InterviewQuestion(user_id=other, content="另一个问题", category="经历", source="测试")
                db.add_all([question, private_question])
                db.flush()
                modified_pair = {**pair, "question": "另一个问题？"}
                modified = await client.put(url + "/confirmed-pairs", json={
                    "pairs": [modified_pair], "expected_revision": revised.json()["revision"],
                })
                links_url = url + "/question-links"
                matches = (await client.get(links_url)).json()
                self.assertEqual(matches["matches"], [{
                    "pair_index": 0, "question_id": str(question.id), "question": question.content, "linked": False,
                }])
                payload = {"pair_index": 0, "expected_revision": modified.json()["revision"]}
                foreign = await client.put(links_url, json={**payload, "question_id": str(private_question.id)})
                self.assertEqual(foreign.status_code, 404)
                linked = await client.put(links_url, json={**payload, "question_id": str(question.id)})
                self.assertEqual(linked.status_code, 200, linked.text)
                self.assertTrue((await client.get(links_url)).json()["matches"][0]["linked"])
                self.assertEqual(db.scalars(select(InterviewAnswerVersion).where(
                    InterviewAnswerVersion.question_id == question.id
                )).all(), [])
                self.assertEqual((await client.put(links_url, json={**payload, "question_id": None})).status_code, 409)
                unlinked = await client.put(links_url, json={
                    **payload, "question_id": None, "expected_revision": linked.json()["revision"],
                })
                self.assertEqual(unlinked.status_code, 200)
                self.assertFalse((await client.get(links_url)).json()["matches"][0]["linked"])
                user.id = other
                self.assertEqual((await client.get(links_url)).status_code, 404)
                self.assertEqual((await client.get(url)).status_code, 404)
                self.assertEqual((await client.get(url + "/history")).status_code, 404)
                self.assertEqual((await client.get(base, params={"project_id": str(project.id)})).status_code, 404)
        engine.dispose()
