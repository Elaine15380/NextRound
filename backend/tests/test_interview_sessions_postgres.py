"""Opt-in real PostgreSQL smoke test inside a rollback-only temporary schema."""

import os
import unittest
from uuid import uuid4
from unittest.mock import patch

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.agents.interview_session import SessionReview, TranscriptDraft
from app.core.config import settings
from app.db.base import Base
from app.db.models.interview import InterviewAnswerVersion, InterviewProject, InterviewProjectImage, InterviewQuestion, InterviewSession, InterviewSessionHistory
from app.schemas.interview_library import InterviewRecordUpdate
from app.schemas.interview_session import ConfirmPairs, ConfirmedPairToLibrary, SessionCreate, TranscriptPair
from app.services.interview_session import InterviewSessionService


class FakeModel:
    def with_structured_output(self, schema, *, method):
        self.schema = schema
        return self

    async def ainvoke(self, messages):
        if self.schema is TranscriptDraft:
            return TranscriptDraft(pairs=[TranscriptPair(question="问题？", answer="回答。", source_excerpt="问题？回答。", uncertainty="")])
        return SessionReview(summary="总结", strengths=[], improvements=[], missing_information=[])


@unittest.skipUnless(os.getenv("RUN_INTERVIEW_PG_TEST") == "1", "PostgreSQL test is opt-in")
class PostgresWorkflowTest(unittest.IsolatedAsyncioTestCase):
    async def test_saved_interview_workflow(self):
        engine = create_async_engine(settings.DATABASE_URL)
        try:
            async with engine.connect() as connection:
                transaction = await connection.begin()
                try:
                    schema = "interview_workflow_test_" + uuid4().hex
                    await connection.execute(text(f'CREATE SCHEMA "{schema}"'))
                    await connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
                    await connection.execute(text("CREATE TABLE users (id UUID PRIMARY KEY)"))
                    await connection.execute(text("CREATE TABLE conversations (id UUID PRIMARY KEY, user_id UUID, title VARCHAR(255), is_archived BOOLEAN NOT NULL DEFAULT false, is_demo BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ)"))
                    tables = [model.__table__ for model in (InterviewProject, InterviewProjectImage, InterviewQuestion, InterviewSession, InterviewAnswerVersion, InterviewSessionHistory)]
                    await connection.run_sync(lambda conn: Base.metadata.create_all(conn, tables=tables))
                    owner = uuid4()
                    await connection.execute(text("INSERT INTO users (id) VALUES (:id)"), {"id": owner})
                    async with AsyncSession(bind=connection, expire_on_commit=False) as db:
                        project = InterviewProject(user_id=owner, company="测试", position="岗位", job_description="JD")
                        db.add(project)
                        await db.flush()
                        service = InterviewSessionService(db)
                        image_bytes = b"original-jd-image-bytes"
                        with patch("app.services.interview_library.extract_interview_document", return_value="岗位图片文字"):
                            await service.library.add_project_images(owner, project.id, [{"filename": "jd.png", "content_type": "image/png", "file_data": image_bytes}])
                        images = await service.library.list_project_images(owner, project.id)
                        self.assertEqual(len(images), 1)
                        saved_image = await service.library.get_project_image(owner, project.id, images[0].id)
                        self.assertEqual(saved_image.file_data, image_bytes)
                        record = await service.create(owner, SessionCreate(project_id=project.id, title="一面", raw_transcript="问题？回答。"))
                        record = await service.extract(owner, record.id, FakeModel())
                        pair = TranscriptPair(question="问题？", answer="回答。", source_excerpt="问题？回答。", uncertainty="")
                        record = await service.confirm(owner, record.id, ConfirmPairs(pairs=[pair], expected_revision=record.revision))
                        record = await service.review(owner, record.id, FakeModel())
                        ids = await service.save_pair(owner, record.id, ConfirmedPairToLibrary(pair_index=0, expected_revision=record.revision, category="通用", title="基础版"))
                        answer = await db.get(InterviewAnswerVersion, ids["answer_id"])
                        self.assertEqual(answer.source_pair_snapshot["answer"], "回答。")
                        saved_record = await service.library.update_interview_record(owner, project.id, InterviewRecordUpdate.model_validate({"expected_revision": 0, "result": "进行中", "timeline": [{"id": str(uuid4()), "date": "2026-01-01", "event": "投递"}], "rounds": [{"id": str(uuid4()), "name": "一面", "session_id": str(record.id), "questions": "问题？", "summary": "总结"}]}))
                        self.assertEqual(saved_record["revision"], 1)
                        self.assertEqual((await service.library.get_interview_record(owner, project.id))["rounds"][0]["session_id"], str(record.id))
                        new_round_id = uuid4()
                        saved_record["rounds"].append({"id": str(new_round_id), "name": "二面", "date": None, "result": "", "questions": "", "summary": "", "session_id": None})
                        saved_record = await service.library.update_interview_record(owner, project.id, InterviewRecordUpdate.model_validate({"expected_revision": saved_record["revision"], "result": saved_record["result"], "timeline": saved_record["timeline"], "rounds": saved_record["rounds"]}))
                        linked_session = await service.create(owner, SessionCreate(project_id=project.id, round_id=new_round_id, title="二面复盘", raw_transcript="问题？回答。"))
                        self.assertEqual((await service.library.get_interview_record(owner, project.id))["rounds"][1]["session_id"], str(linked_session.id))
                        conversation_id = uuid4()
                        await connection.execute(text("INSERT INTO conversations (id, user_id) VALUES (:id, :owner)"), {"id": conversation_id, "owner": owner})
                        await service.link_conversation(owner, linked_session.id, conversation_id)
                        self.assertEqual((await service.library.get_interview_record(owner, project.id))["rounds"][1]["conversation_id"], str(conversation_id))
                        from app.core.exceptions import BadRequestError
                        with self.assertRaises(BadRequestError):
                            await service.create(owner, SessionCreate(project_id=project.id, round_id=new_round_id, title="重复", raw_transcript="内容"))
                        project_answers = await service.library.list_project_answers(owner, project.id)
                        self.assertEqual([item.id for item in project_answers], [answer.id])
                        record = await service.confirm(owner, record.id, ConfirmPairs(pairs=[pair], expected_revision=record.revision))
                        history = await service.history(owner, record.id, 0, 50)
                        self.assertEqual(history[0].review_result["summary"], "总结")
                finally:
                    await transaction.rollback()
        finally:
            await engine.dispose()
