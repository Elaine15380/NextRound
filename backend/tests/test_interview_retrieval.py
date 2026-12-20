"""Isolated database tests for evidence scope, without model calls."""
import unittest
import io
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import UploadFile
from sqlalchemy import Column, MetaData, Table, Uuid, create_engine
from sqlalchemy.orm import Session

from app.db.models.interview import InterviewAnswerVersion, InterviewFact, InterviewMaterial, InterviewProject, InterviewProjectImage, InterviewQuestion, InterviewResume, InterviewResumeProject, InterviewSession, InterviewExperience, InterviewResumeExperience, InterviewMaterialExperience
from app.services.interview_retrieval import retrieve_evidence
from app.api.routes.v1.interview_library import MaterialLinks, create_material, get_material_file, update_material_links, replace_material_file, store_cloud_material, refresh_cloud_material
from app.core.exceptions import NotFoundError


class AsyncAdapter:
    def __init__(self, session):
        self.session = session

    async def execute(self, statement):
        return self.session.execute(statement)

    def add(self, item):
        self.session.add(item)

    async def flush(self):
        self.session.flush()

    async def refresh(self, item):
        self.session.refresh(item)


class RetrievalTest(unittest.IsolatedAsyncioTestCase):
    async def test_upload_link_and_owner_protection(self):
        engine = create_engine("sqlite:///:memory:")
        metadata = MetaData()
        Table("users", metadata, Column("id", Uuid, primary_key=True))
        for model in (InterviewProject, InterviewResume, InterviewMaterial):
            model.__table__.to_metadata(metadata)
        metadata.create_all(engine)
        owner, stranger = uuid4(), uuid4()
        with Session(engine) as session:
            db = AsyncAdapter(session)
            project = InterviewProject(user_id=owner, company="公司", position="产品", job_description="", interview_record={})
            session.add(project); session.flush()
            upload = UploadFile(filename="项目.md", file=io.BytesIO("流量治理项目资料".encode()))
            material = await create_material(SimpleNamespace(id=owner), db, upload)
            from uuid import UUID
            material_id = UUID(material["id"])
            updated = await update_material_links(material_id, MaterialLinks(project_ids=[project.id]), SimpleNamespace(id=owner), db)
            self.assertEqual(updated["project_ids"], [str(project.id)])
            self.assertEqual((await get_material_file(material_id, SimpleNamespace(id=owner), db))["content"], "流量治理项目资料")
            replacement = UploadFile(filename="新版.md", file=io.BytesIO("更新后的流量治理".encode()))
            replaced = await replace_material_file(material_id, SimpleNamespace(id=owner), db, replacement)
            self.assertEqual(replaced["project_ids"], [str(project.id)])
            self.assertEqual((await get_material_file(material_id, SimpleNamespace(id=owner), db))["content"], "更新后的流量治理")
            item = await store_cloud_material(db, owner, material_id, "云资料", "飞书文档文字快照.md", "旧内容", "feishu", "https://example.feishu.cn/docx/Abc123")
            await db.flush()
            with patch("app.services.feishu_cli.require_owner"), patch("app.services.feishu_cli.read_document", new=AsyncMock(return_value="云文档新内容")):
                refreshed = await refresh_cloud_material(material_id, SimpleNamespace(id=owner), db)
            self.assertEqual(refreshed["project_ids"], [str(project.id)])
            self.assertEqual(item.content, "云文档新内容")
            with patch("app.services.feishu_cli.require_owner"), patch("app.services.feishu_cli.read_document", new=AsyncMock(side_effect=RuntimeError("read failed"))):
                with self.assertRaises(RuntimeError):
                    await refresh_cloud_material(material_id, SimpleNamespace(id=owner), db)
            self.assertEqual(item.content, "云文档新内容")
            with self.assertRaises(NotFoundError):
                await refresh_cloud_material(material_id, SimpleNamespace(id=stranger), db)
            with self.assertRaises(NotFoundError):
                await get_material_file(material_id, SimpleNamespace(id=stranger), db)
            with self.assertRaises(NotFoundError):
                await update_material_links(material_id, MaterialLinks(project_ids=[uuid4()]), SimpleNamespace(id=owner), db)
        engine.dispose()

    async def test_owner_and_project_scope(self):
        engine = create_engine("sqlite:///:memory:")
        metadata = MetaData()
        Table("users", metadata, Column("id", Uuid, primary_key=True))
        for model in (InterviewProject, InterviewProjectImage, InterviewQuestion, InterviewResume, InterviewResumeProject, InterviewSession, InterviewAnswerVersion, InterviewMaterial, InterviewFact, InterviewExperience, InterviewResumeExperience, InterviewMaterialExperience):
            model.__table__.to_metadata(metadata)
        metadata.create_all(engine)
        owner, stranger = uuid4(), uuid4()
        with Session(engine) as session:
            project = InterviewProject(user_id=owner, company="公司", position="产品", job_description="流量治理岗位", interview_record={"rounds": [{"name": "一面", "summary": "流量治理总结"}]})
            session.add(project); session.flush()
            session.add_all([
                InterviewMaterial(user_id=owner, title="相关资料", filename="a.txt", content="流量治理项目经验", file_data=b"a", resume_ids=[], project_ids=[str(project.id)]),
                InterviewMaterial(user_id=owner, title="其他岗位资料", filename="b.txt", content="流量治理项目经验", file_data=b"b", resume_ids=[], project_ids=[str(uuid4())]),
                InterviewMaterial(user_id=stranger, title="他人资料", filename="c.txt", content="流量治理项目经验", file_data=b"c", resume_ids=[], project_ids=[]),
            ]); session.flush()
            with patch.dict("os.environ", {"NEXTROUND_VECTOR_SEARCH": "false"}):
                results = await retrieve_evidence(AsyncAdapter(session), owner, "流量治理", project.id)
            titles = {item["title"] for item in results}
            self.assertIn("相关资料", titles)
            self.assertIn("面试总结：一面", titles)
            self.assertIn("其他岗位资料", titles)
            self.assertNotIn("他人资料", titles)
        engine.dispose()
