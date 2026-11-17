"""Opt-in file-to-review test with synthetic files, local OCR, and rollback-only DB."""

import io
import os
import unittest
import zipfile
from types import SimpleNamespace
from uuid import uuid4

import pymupdf
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from httpx import ASGITransport, AsyncClient
from PIL import Image, ImageDraw, ImageFont
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.agents.interview_session import SessionReview, TranscriptDraft
from app.api.deps import get_current_user, get_db_session
from app.api.routes.v1.interview_review import get_review_model
from app.api.routes.v1.interview_sessions import router
from app.core.config import settings
from app.core.exceptions import AppException
from app.db.base import Base
from app.db.models.interview import InterviewAnswerVersion, InterviewProject, InterviewQuestion, InterviewSession


class FakeModel:
    def with_structured_output(self, schema, *, method):
        self.schema = schema
        return self

    async def ainvoke(self, messages):
        if self.schema is TranscriptDraft:
            return TranscriptDraft(pairs=[{"question": "Tell me more", "answer": "I did research", "source_excerpt": "NOT IN SOURCE", "uncertainty": "speaker unclear"}])
        return SessionReview(summary="模拟复盘", strengths=[], improvements=[], missing_information=[])


def samples():
    text_content = "Question: Tell me more\nAnswer: I did research"
    doc = io.BytesIO()
    with zipfile.ZipFile(doc, "w") as archive:
        archive.writestr("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Question: Tell me more</w:t></w:r></w:p><w:p><w:r><w:t>Answer: I did research</w:t></w:r></w:p></w:body></w:document>')
    with pymupdf.open() as pdf:
        pdf.new_page().insert_text((72, 72), "Question: Tell me more")
        text_pdf = pdf.tobytes()
    image = Image.new("RGB", (1000, 180), "white")
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 48)
    ImageDraw.Draw(image).text((30, 35), "Interview question", font=font, fill="black")
    png = io.BytesIO()
    image.save(png, format="PNG")
    with pymupdf.open() as pdf:
        page = pdf.new_page(width=500, height=90)
        page.insert_image(page.rect, stream=png.getvalue())
        scanned_pdf = pdf.tobytes()
    return [("interview.txt", text_content.encode()), ("interview.docx", doc.getvalue()), ("text.pdf", text_pdf), ("image.png", png.getvalue()), ("scan.pdf", scanned_pdf)]


@unittest.skipUnless(os.getenv("RUN_INTERVIEW_PG_TEST") == "1", "PostgreSQL test is opt-in")
class FileToReviewTest(unittest.IsolatedAsyncioTestCase):
    async def test_file_to_confirmed_review(self):
        engine = create_async_engine(settings.DATABASE_URL)
        try:
            async with engine.connect() as connection:
                transaction = await connection.begin()
                try:
                    schema = "file_review_test_" + uuid4().hex
                    await connection.execute(text(f'CREATE SCHEMA "{schema}"'))
                    await connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
                    await connection.execute(text("CREATE TABLE users (id UUID PRIMARY KEY)"))
                    tables = [model.__table__ for model in (InterviewProject, InterviewQuestion, InterviewSession, InterviewAnswerVersion)]
                    await connection.run_sync(lambda conn: Base.metadata.create_all(conn, tables=tables))
                    owner = uuid4()
                    await connection.execute(text("INSERT INTO users (id) VALUES (:id)"), {"id": owner})
                    async with AsyncSession(bind=connection, expire_on_commit=False) as db:
                        project = InterviewProject(user_id=owner, company="测试", position="岗位", job_description="JD")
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
                            extracted = []
                            for filename, content in samples():
                                response = await client.post("/interview-sessions/parse-document", files={"file": (filename, content, "application/octet-stream")})
                                self.assertEqual(response.status_code, 200, filename)
                                self.assertIn("question", response.json()["text"].lower(), filename)
                                extracted.append(response.json()["text"])
                            created = await client.post("/interview-sessions", json={"project_id": str(project.id), "title": "测试", "raw_transcript": extracted[1]})
                            url = "/interview-sessions/" + created.json()["id"]
                            draft = (await client.post(url + "/extract")).json()
                            self.assertIn("原文引用无法核实", draft["draft_pairs"][0]["uncertainty"])
                            pair = {"question": "Tell me more", "answer": "I did research", "source_excerpt": extracted[1], "uncertainty": ""}
                            confirmed = (await client.put(url + "/confirmed-pairs", json={"pairs": [pair], "expected_revision": draft["revision"]})).json()
                            reviewed = (await client.post(url + "/review")).json()
                            self.assertEqual(reviewed["review_result"]["summary"], "模拟复盘")
                            self.assertGreater(reviewed["revision"], confirmed["revision"])
                            saved = await client.post(url + "/save-pair", json={"pair_index": 0, "expected_revision": reviewed["revision"], "category": "经历", "title": "一面版"})
                            self.assertEqual(saved.status_code, 201)
                finally:
                    await transaction.rollback()
        finally:
            await engine.dispose()
