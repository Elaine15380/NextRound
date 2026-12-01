"""HTTP tests for the interview library without external services."""

import io
import unittest
from types import SimpleNamespace
from uuid import UUID, uuid4
from unittest.mock import patch, AsyncMock

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from httpx import ASGITransport, AsyncClient
from sqlalchemy import Column, MetaData, Table, Uuid, create_engine, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session
from app.api.routes.v1.interview_library import router
from app.api.routes.v1.interview_review import get_review_model
from app.agents.interview_preparation import PreparationQuestions
from app.agents.interview_sources import SourceEvidence, SourcedQuestion, SourcedQuestions
from app.core.exceptions import NotFoundError, BadRequestError
from app.repositories.interview_session import InterviewChangedError
from app.db.models.interview import InterviewAnswerVersion, InterviewFact, InterviewProject, InterviewQuestion, InterviewTagOrder, InterviewSession, InterviewSearchRun, InterviewQuestionSource, InterviewResume, InterviewResumeProject, InterviewProjectImage, InterviewMaterial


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
    async def test_tag_order_is_scoped_and_follows_rename(self):
        from app.services.interview_library import InterviewLibraryService
        engine = create_engine("sqlite:///:memory:")
        metadata = MetaData()
        Table("users", metadata, Column("id", Uuid, primary_key=True))
        InterviewQuestion.__table__.to_metadata(metadata)
        InterviewTagOrder.__table__.to_metadata(metadata)
        metadata.create_all(engine)
        owner, other = uuid4(), uuid4()
        with Session(engine, expire_on_commit=False) as session:
            session.add_all([InterviewQuestion(user_id=owner, content="问题", category="通用", source="测试", tags=["项目/一", "项目/二", "其他"]), InterviewQuestion(user_id=other, content="其他", category="通用", source="测试", tags=["个人"])]); session.flush()
            service = InterviewLibraryService(SessionAdapter(session))
            self.assertEqual((await service.reorder_tags(owner, "项目", ["项目/二", "项目/一"]))["paths"], ["项目/二", "项目/一"])
            self.assertEqual((await service.get_tag_order(other))["paths"], [])
            with self.assertRaises(BadRequestError):
                await service.reorder_tags(owner, "项目", ["个人", "项目/一"])
            await service.rename_question_tag(owner, "项目", "经历")
            self.assertEqual((await service.get_tag_order(owner))["paths"], ["经历/二", "经历/一"])
        engine.dispose()

    async def test_question_order_is_saved_and_scoped_to_owner(self):
        from app.services.interview_library import InterviewLibraryService
        engine = create_engine("sqlite:///:memory:")
        metadata = MetaData()
        Table("users", metadata, Column("id", Uuid, primary_key=True))
        InterviewQuestion.__table__.to_metadata(metadata)
        InterviewTagOrder.__table__.to_metadata(metadata)
        metadata.create_all(engine)
        owner, other = uuid4(), uuid4()
        with Session(engine, expire_on_commit=False) as session:
            items = [InterviewQuestion(user_id=owner, content=str(index), category="通用", source="测试", tags=[]) for index in range(3)]
            foreign = InterviewQuestion(user_id=other, content="其他用户", category="通用", source="测试", tags=[])
            session.add_all([*items, foreign]); session.flush()
            service = InterviewLibraryService(SessionAdapter(session))
            before = await service.list_questions(owner, skip=0, limit=10)
            await service.reorder_questions(owner, before[0].id, before[2].id, "after")
            after = await service.list_questions(owner, skip=0, limit=10)
            self.assertEqual([item.id for item in after], [before[1].id, before[2].id, before[0].id])
            with self.assertRaises(NotFoundError):
                await service.reorder_questions(owner, before[0].id, foreign.id, "before")
            self.assertIsNone(foreign.sort_order)
        engine.dispose()

    async def test_rename_tag_updates_descendants_and_preserves_other_users(self):
        from app.services.interview_library import InterviewLibraryService
        engine = create_engine("sqlite:///:memory:")
        metadata = MetaData()
        Table("users", metadata, Column("id", Uuid, primary_key=True))
        InterviewQuestion.__table__.to_metadata(metadata)
        InterviewTagOrder.__table__.to_metadata(metadata)
        metadata.create_all(engine)
        owner, other = uuid4(), uuid4()
        with Session(engine, expire_on_commit=False) as session:
            first = InterviewQuestion(user_id=owner, content="问题", category="通用", source="测试", tags=["项目/旧/细分", "项目/新/细分", "其他"])
            second = InterviewQuestion(user_id=owner, content="问题二", category="通用", source="测试", tags=["项目/旧"])
            private = InterviewQuestion(user_id=other, content="其他用户", category="通用", source="测试", tags=["项目/旧"])
            session.add_all([first, second, private]); session.flush()
            service = InterviewLibraryService(SessionAdapter(session))
            result = await service.rename_question_tag(owner, "项目/旧", "新")
            self.assertEqual(result["updated_questions"], 2)
            self.assertEqual(first.tags, ["项目/新/细分", "其他"])
            self.assertEqual(second.tags, ["项目/新"])
            self.assertEqual(private.tags, ["项目/旧"])
            with self.assertRaises(BadRequestError):
                await service.rename_question_tag(owner, "项目/新", "过" * 49)
            self.assertEqual(second.tags, ["项目/新"])
        engine.dispose()

    async def test_library_and_ownership(self):
        engine = create_engine("sqlite:///:memory:")
        metadata = MetaData()
        Table("users", metadata, Column("id", Uuid, primary_key=True))
        for model in (InterviewProject, InterviewQuestion, InterviewTagOrder, InterviewSession, InterviewAnswerVersion, InterviewFact, InterviewSearchRun, InterviewQuestionSource, InterviewResume, InterviewResumeProject, InterviewProjectImage, InterviewMaterial):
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
        app.add_exception_handler(BadRequestError, lambda request, exc: JSONResponse({"detail": exc.message}, status_code=400))
        app.add_exception_handler(InterviewChangedError, lambda request, exc: JSONResponse({"detail": exc.message}, status_code=409))
        with Session(engine, expire_on_commit=False) as session:
            app.dependency_overrides[get_current_user] = lambda: current
            app.dependency_overrides[get_db_session] = lambda: SessionAdapter(session)
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                prefix = "/interview-library"
                for endpoint in ("questions", "answers"):
                    self.assertEqual((await client.get(f"{prefix}/{endpoint}?limit=500")).status_code, 200)
                    self.assertEqual((await client.get(f"{prefix}/{endpoint}?limit=501")).status_code, 422)
                fact = await client.post(prefix + "/facts", json={"content": "做过访谈"})
                self.assertEqual(fact.status_code, 201)
                fact_id = fact.json()["id"]
                self.assertEqual((await client.put(f"{prefix}/facts/{fact_id}", json={"content": "参与过访谈"})).status_code, 200)
                project = await client.post(prefix + "/projects", json={"company": "A", "position": "产品", "job_description": "JD"})
                self.assertEqual(project.status_code, 201)
                project_id = project.json()["id"]
                from PIL import Image
                image_buffer = io.BytesIO()
                Image.new("RGB", (20, 20), "white").save(image_buffer, format="PNG")
                png_data = image_buffer.getvalue()
                with patch("app.services.interview_library.extract_interview_document", return_value="图片中的岗位要求") as upload_ocr:
                    image_project = await client.post(prefix + "/projects/with-images", data={"company": "图片公司", "position": "岗位", "job_description": ""}, files=[("files", ("jd.png", png_data, "image/png"))])
                self.assertEqual(image_project.status_code, 201, image_project.text)
                upload_ocr.assert_called_once_with(png_data, "jd.png")
                image_project_id = image_project.json()["id"]
                self.assertEqual(image_project.json()["job_description"], "")
                listed_images = await client.get(f"{prefix}/projects/{image_project_id}/jd-images")
                self.assertEqual(len(listed_images.json()), 1)
                image_id = listed_images.json()[0]["id"]
                image_response = await client.get(f"{prefix}/projects/{image_project_id}/jd-images/{image_id}")
                import base64
                self.assertEqual(base64.b64decode(image_response.json()["base64"]), png_data)
                self.assertEqual(image_response.json()["content_type"], "image/png")
                raw_image = await client.get(f"{prefix}/projects/{image_project_id}/jd-images/{image_id}/raw")
                self.assertEqual(raw_image.status_code, 200)
                self.assertEqual(raw_image.content, png_data)
                self.assertEqual(raw_image.headers["content-type"], "image/png")
                self.assertEqual(raw_image.headers["cache-control"], "private, no-cache")
                etag = raw_image.headers["etag"]
                unchanged = await client.get(f"{prefix}/projects/{image_project_id}/jd-images/{image_id}/raw", headers={"If-None-Match": etag})
                self.assertEqual(unchanged.status_code, 304)
                self.assertEqual(unchanged.content, b"")
                with patch("app.services.interview_library.extract_interview_document", side_effect=AssertionError("cached image should not be reprocessed")) as ocr:
                    generated = await client.post(f"{prefix}/projects/{image_project_id}/suggest-questions", json={"fact_ids": []})
                self.assertEqual(generated.status_code, 200, generated.text)
                self.assertIn("图片中的岗位要求", model.messages[1].content)
                context = await client.get(f"{prefix}/projects/{image_project_id}/jd-context")
                self.assertEqual(context.status_code, 200)
                self.assertEqual(context.json()["job_description"], "图片中的岗位要求")
                ocr.assert_not_called()
                self.assertEqual((await client.get(f"{prefix}/projects/{image_project_id}")).json()["job_description"], "")
                with patch("app.services.interview_library.extract_interview_document", return_value="第二张图片文字"):
                    updated_jd = await client.put(f"{prefix}/projects/{image_project_id}/jd", data={"job_description": "文字版 JD"}, files=[("files", ("second.png", png_data, "image/png"))])
                self.assertEqual(updated_jd.status_code, 200, updated_jd.text)
                self.assertEqual(len((await client.get(f"{prefix}/projects/{image_project_id}/jd-images")).json()), 2)
                with patch("app.services.interview_library.extract_interview_document", side_effect=AssertionError("unexpected repeat OCR")):
                    generated = await client.post(f"{prefix}/projects/{image_project_id}/suggest-questions", json={"fact_ids": []})
                self.assertEqual(generated.status_code, 200)
                self.assertIn("文字版 JD", model.messages[1].content)
                self.assertIn("图片中的岗位要求", model.messages[1].content)
                self.assertIn("第二张图片文字", model.messages[1].content)
                image_row = session.get(InterviewProjectImage, UUID(image_id))
                image_row.extracted_text = None
                session.flush()
                with patch("app.services.interview_library.extract_interview_document", return_value="历史图片识别") as legacy_ocr:
                    legacy_result = await client.post(f"{prefix}/projects/{image_project_id}/suggest-questions", json={"fact_ids": []})
                self.assertEqual(legacy_result.status_code, 200)
                legacy_ocr.assert_called_once()
                self.assertEqual(image_row.extracted_text, "历史图片识别")
                fake_revision = AsyncMock(return_value={"revised_answer": "回答", "revision_notes": [], "facts_to_confirm": []})
                with patch("app.agents.interview_revision.run_interview_revision", fake_revision), patch("app.services.interview_library.extract_interview_document", side_effect=AssertionError("unexpected repeat OCR")):
                    revised = await client.post(f"{prefix}/projects/{image_project_id}/revise", json={"interview_question": "问题", "original_answer": "回答", "review_feedback": "建议", "user_notes": "备注"})
                self.assertEqual(revised.status_code, 200, revised.text)
                self.assertIn("历史图片识别", fake_revision.await_args.args[0].job_description)
                self.assertIn("第二张图片文字", fake_revision.await_args.args[0].job_description)
                with patch("app.services.interview_library.extract_interview_document", side_effect=BadRequestError(message="无法识别")):
                    failed = await client.post(prefix + "/projects/with-images", data={"company": "识别失败", "position": "岗位"}, files=[("files", ("jd.png", png_data, "image/png"))])
                self.assertEqual(failed.status_code, 201)
                self.assertTrue(failed.json()["jd_ocr_pending"])
                failed_project = failed.json()["id"]
                failed_images = (await client.get(f"{prefix}/projects/{failed_project}/jd-images")).json()
                self.assertEqual(base64.b64decode((await client.get(f"{prefix}/projects/{failed_project}/jd-images/{failed_images[0]['id']}")).json()["base64"]), png_data)
                with patch("app.services.interview_library.extract_interview_document", return_value="重试成功") as retry:
                    self.assertEqual((await client.post(f"{prefix}/projects/{failed_project}/suggest-questions", json={"fact_ids": []})).status_code, 200)
                retry.assert_called_once()
                self.assertIn("重试成功", model.messages[1].content)
                self.assertEqual((await client.get(f"{prefix}/projects/{project_id}/jd-images/{image_id}")).status_code, 404)
                self.assertEqual((await client.get(f"{prefix}/projects/{project_id}/jd-images/{image_id}/raw")).status_code, 404)
                invalid = await client.post(prefix + "/projects/with-images", data={"company": "A", "position": "B"}, files=[("files", ("bad.png", b"not image", "image/png"))])
                self.assertEqual(invalid.status_code, 400)

                record_url = f"{prefix}/projects/{project_id}/record"
                self.assertEqual((await client.get(record_url)).json(), {"result": "", "timeline": [], "rounds": [], "revision": 0})
                round_id, event_id = str(uuid4()), str(uuid4())
                session_item = InterviewSession(user_id=owner, project_id=UUID(project_id), title="一面复盘", raw_transcript="示例")
                session.add(session_item)
                session.flush()
                payload = {"expected_revision": 0, "result": "进行中", "timeline": [{"id": event_id, "date": "2026-01-01", "event": "投递", "notes": "备注"}], "rounds": [{"id": round_id, "name": "一面", "date": "2026-01-03", "result": "通过", "questions": "介绍项目", "summary": "准备更充分", "session_id": str(session_item.id)}]}
                stored_record = await client.put(record_url, json=payload)
                self.assertEqual(stored_record.status_code, 200, stored_record.text)
                self.assertEqual(stored_record.json()["revision"], 1)
                self.assertEqual((await client.get(record_url)).json()["rounds"][0]["questions"], "介绍项目")
                self.assertEqual((await client.put(record_url, json=payload)).status_code, 409)
                self.assertEqual((await client.get(record_url)).json()["result"], "进行中")
                other_project = await client.post(prefix + "/projects", json={"company": "B", "position": "设计", "job_description": "JD"})
                payload["expected_revision"] = 0
                self.assertEqual((await client.put(f"{prefix}/projects/{other_project.json()['id']}/record", json=payload)).status_code, 404)

                upload = await client.post(prefix + "/resumes", data={"title": "产品版", "content": "核对后的简历", "project_id": project_id}, files={"file": ("resume.txt", "原始简历".encode(), "text/plain")})
                self.assertEqual(upload.status_code, 201, upload.text)
                automatic = await client.post(prefix + "/resumes", data={"title": "自动提取版"}, files={"file": ("resume.txt", "简历内容".encode(), "text/plain")})
                self.assertEqual(automatic.status_code, 201, automatic.text)
                self.assertEqual(automatic.json()["content"], "简历内容")
                resume_id = upload.json()["id"]
                auto_project = await client.post(prefix + "/projects", json={"company": "新公司", "position": "新岗位", "job_description": "岗位 JD", "resume_id": resume_id})
                self.assertEqual(auto_project.status_code, 201, auto_project.text)
                auto_id = auto_project.json()["id"]
                linked = next(r for r in (await client.get(prefix + "/resumes")).json() if r["id"] == resume_id)
                self.assertIn(auto_id, linked["project_ids"])
                suggested = await client.post(f"{prefix}/projects/{auto_id}/suggest-questions", json={"fact_ids": []})
                self.assertEqual(suggested.status_code, 200)
                self.assertIn("核对后的简历", model.messages[1].content)
                image_linked = await client.post(prefix + "/projects/with-images", data={"company": "图片公司", "position": "岗位", "resume_id": resume_id}, files=[("files", ("jd.png", png_data, "image/png"))])
                self.assertEqual(image_linked.status_code, 201, image_linked.text)
                linked = next(r for r in (await client.get(prefix + "/resumes")).json() if r["id"] == resume_id)
                self.assertIn(image_linked.json()["id"], linked["project_ids"])
                self.assertEqual((await client.post(prefix + "/projects", json={"company": "A", "position": "B", "job_description": "JD", "resume_id": str(uuid4())})).status_code, 404)
                multi = await client.put(f"{prefix}/resumes/{resume_id}", json={"title": "产品版", "content": "核对后的简历", "project_ids": [project_id, image_project_id]})
                self.assertEqual(multi.status_code, 200, multi.text)
                self.assertEqual(set(multi.json()["project_ids"]), {project_id, image_project_id})
                conflict = await client.put(f"{prefix}/resumes/{automatic.json()['id']}", json={"title": "自动提取版", "content": "简历内容", "project_ids": [image_project_id]})
                self.assertEqual(conflict.status_code, 400)
                self.assertEqual(set(next(r for r in (await client.get(prefix + "/resumes")).json() if r["id"] == resume_id)["project_ids"]), {project_id, image_project_id})
                self.assertTrue(any(r["project_id"] == project_id for r in (await client.get(prefix + "/resumes")).json()))
                self.assertEqual((await client.get(f"{prefix}/resumes/{resume_id}/file")).json()["base64"], "5Y6f5aeL566A5Y6G")
                self.assertEqual((await client.put(f"{prefix}/resumes/{resume_id}", json={"title": "新版本名称", "content": "校对内容", "project_id": None})).status_code, 200)
                suggestions = await client.post(f"{prefix}/projects/{project_id}/suggest-questions", json={"fact_ids": [fact_id]})
                self.assertEqual(suggestions.json()["questions"], ["请介绍访谈经历"])
                self.assertIn("参与过访谈", model.messages[1].content)
                with_resume = await client.post(f"{prefix}/projects/{project_id}/suggest-questions", json={"fact_ids": [], "resume_id": resume_id})
                self.assertEqual(with_resume.status_code, 200)
                self.assertIn("校对内容", model.messages[1].content)
                await client.put(f"{prefix}/resumes/{resume_id}", json={"title": "新版本名称", "content": "校对内容", "project_id": other_project.json()["id"]})
                cross_project_resume = await client.post(f"{prefix}/projects/{project_id}/suggest-questions", json={"fact_ids": [], "resume_id": resume_id})
                self.assertEqual(cross_project_resume.status_code, 200)
                self.assertEqual((await client.post(f"{prefix}/projects/{project_id}/xiaohongshu-search", json={"limit": 5})).status_code, 410)
                self.assertEqual((await client.post(f"{prefix}/xiaohongshu/status")).status_code, 410)
                self.assertEqual((await client.post(f"{prefix}/projects/{project_id}/search-questions")).status_code, 410)
                mock_clues = AsyncMock(return_value=[{"url": "https://www.xiaohongshu.com/explore/example", "title": "面经", "snippet": "搜索摘要"}])
                previous_messages = model.messages
                with patch("app.api.routes.v1.interview_library.search_interview_sources", mock_clues):
                    clues = await client.post(f"{prefix}/projects/{project_id}/search-clues", json={"limit": 20})
                self.assertEqual(clues.status_code, 200)
                self.assertIs(model.messages, previous_messages)
                mock_clues.assert_awaited_once_with("A", "产品", limit=20)
                self.assertEqual(clues.json()["sources"][0]["snippet"], "搜索摘要")
                self.assertEqual((await client.post(f"{prefix}/projects/{project_id}/organize-sources", json={"sources": []})).status_code, 404)
                from app.services.interview_search_records import InterviewSearchRecords
                historical = await InterviewSearchRecords(SessionAdapter(session)).create_run(owner, UUID(project_id), [{"url": "https://example.com/post", "title": "历史来源", "snippet": "如何做需求分析？"}], [{"question": "如何做需求分析？", "evidence": [{"source_index": 0, "quote": "如何做需求分析？"}], "matching_source_count": 1}])
                run_id = str(historical.id)
                saved = await client.post(f"{prefix}/search-runs/{run_id}/confirm", json={"candidate_index": 0, "content": "如何做需求分析？", "category": "岗位"})
                self.assertEqual(saved.status_code, 201)
                self.assertIn("面经", saved.json()["tags"])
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
                imported_answer = (await client.get(f"{prefix}/questions/{imported_id}/answers")).json()[0]
                self.assertEqual(imported_answer["content"], "已有回答")
                self.assertEqual(imported_answer["title"], "基础版")
                stored_answer = session.execute(select(InterviewAnswerVersion).where(InterviewAnswerVersion.id == UUID(imported_answer["id"]))).scalar_one()
                stored_answer.title = "导入版"
                session.flush()
                self.assertEqual((await client.get(f"{prefix}/questions/{imported_id}/answers")).json()[0]["title"], "基础版")
                self.assertEqual(next(a for a in (await client.get(prefix + "/answers")).json() if a["id"] == imported_answer["id"])["title"], "基础版")
                self.assertEqual(stored_answer.title, "导入版")
                exported = await client.get(prefix + "/questions/export")
                self.assertEqual(exported.status_code, 200)
                self.assertIn("已有回答", exported.json()["markdown"])
                self.assertIn("### 基础版\n", exported.json()["markdown"])
                self.assertNotIn("导入版", exported.json()["markdown"])
                self.assertIn("#项目", exported.json()["markdown"])
                answer_url = f"{prefix}/questions/{imported_id}/answers/{imported_answer['id']}"
                update = {"title": "基础版", "content": "修改后的回答", "project_id": None}
                self.assertEqual((await client.patch(answer_url, json=update)).json()["content"], "修改后的回答")
                self.assertEqual(len((await client.get(f"{prefix}/questions/{imported_id}/answers")).json()), 1)
                self.assertEqual((await client.patch(f"{prefix}/questions/{question_id}/answers/{imported_answer['id']}", json=update)).status_code, 404)
                self.assertEqual((await client.patch(answer_url, json={**update, "project_id": str(uuid4())})).status_code, 404)
                current.id = other
                self.assertEqual((await client.patch(answer_url, json=update)).status_code, 404)
                current.id = owner
                base = f"{prefix}/questions/{question_id}"
                for title in ("基础版", "岗位版"):
                    response = await client.post(base + "/answers", json={"title": title, "content": title, "project_id": project_id})
                    self.assertEqual(response.status_code, 201)
                self.assertEqual(len((await client.get(base + "/answers")).json()), 2)
                library_answers = await client.get(prefix + "/answers")
                self.assertEqual(library_answers.status_code, 200)
                self.assertEqual(len([a for a in library_answers.json() if a["question_id"] == question_id]), 2)
                project_answers = await client.get(f"{prefix}/projects/{project_id}/answers")
                self.assertEqual(project_answers.status_code, 200)
                self.assertEqual(len(project_answers.json()), 2)
                self.assertEqual((await client.patch(base, json={"category": "自我介绍"})).json()["category"], "自我介绍")
                self.assertEqual((await client.patch(f"{prefix}/projects/{project_id}", json={"company": "B"})).json()["company"], "B")
                self.assertEqual((await client.patch(base, json={"content": None})).status_code, 422)
                bulk = await client.post(prefix + "/questions/import", json={"questions": [
                    {"content": f"批量问题{i}", "answer": f"回答{i}", "tags": ["项目类问题/示例项目"]} for i in range(109)
                ]})
                self.assertEqual(bulk.status_code, 201, bulk.text)
                self.assertEqual(len(bulk.json()), 109)
                self.assertTrue(all(q["tags"] == ["项目类问题/示例项目"] for q in bulk.json()))
                current.id = other
                self.assertEqual((await client.get(f"{prefix}/projects/{image_project_id}/jd-images")).status_code, 404)
                self.assertEqual((await client.get(f"{prefix}/projects/{image_project_id}/jd-images/{image_id}")).status_code, 404)
                self.assertEqual((await client.get(f"{prefix}/projects/{image_project_id}/jd-images/{image_id}/raw")).status_code, 404)
                self.assertEqual((await client.get(f"{prefix}/projects/{image_project_id}/jd-images/{image_id}/raw", headers={"If-None-Match": etag})).status_code, 404)
                self.assertEqual((await client.put(f"{prefix}/projects/{image_project_id}/jd", data={"job_description": "越权"})).status_code, 404)
                self.assertEqual((await client.get(record_url)).status_code, 404)
                self.assertEqual((await client.put(record_url, json=payload)).status_code, 404)
                self.assertEqual((await client.get(prefix + "/answers")).json(), [])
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
