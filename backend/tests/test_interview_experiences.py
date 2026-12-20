"""Offline tests for experience links, retrieval priority and user isolation."""

import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from sqlalchemy import Column, MetaData, Table, Uuid, create_engine
from sqlalchemy.orm import Session

from app.api.routes.v1.interview_library import (
    ExperienceAssociations, ExperienceCreate, ExperienceLinks, ProjectResumeLink, create_experience,
    delete_experience, list_experiences, set_material_experiences,
    set_experience_associations, set_project_resume, set_resume_experiences,
)
from app.core.exceptions import NotFoundError
from app.db.models.interview import (
    InterviewAnswerVersion, InterviewExperience, InterviewFact, InterviewMaterial,
    InterviewMaterialExperience, InterviewProject, InterviewProjectImage, InterviewQuestion,
    InterviewResume, InterviewResumeExperience, InterviewResumeProject, InterviewSession,
)
from app.services.evidence_ranking import rank_evidence
from app.services.interview_retrieval import collect_evidence
from app.services.vector_retrieval import content_key, rank_vectors


class AsyncAdapter:
    def __init__(self, session): self.session = session
    async def execute(self, stmt): return self.session.execute(stmt)
    def add(self, item): self.session.add(item)
    async def delete(self, item): self.session.delete(item)
    async def flush(self): self.session.flush()


class ExperiencesTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        metadata = MetaData()
        Table("users", metadata, Column("id", Uuid, primary_key=True))
        for model in (InterviewProject, InterviewProjectImage, InterviewQuestion, InterviewResume,
                      InterviewResumeProject, InterviewSession, InterviewAnswerVersion, InterviewMaterial,
                      InterviewFact, InterviewExperience, InterviewResumeExperience, InterviewMaterialExperience):
            model.__table__.to_metadata(metadata)
        metadata.create_all(self.engine)
        self.session = Session(self.engine)
        self.db = AsyncAdapter(self.session)
        self.owner, self.other = uuid4(), uuid4()
        self.user = SimpleNamespace(id=self.owner)
        self.project = InterviewProject(user_id=self.owner, company="公司", position="岗位", job_description="职位", interview_record={})
        self.resume = InterviewResume(user_id=self.owner, title="简历", filename="r.txt", content="简历正文", file_data=b"r")
        self.material = InterviewMaterial(user_id=self.owner, title="关联资料", filename="a.txt", content="项目背景和设计内容", file_data=b"a", resume_ids=[], project_ids=[])
        self.unlinked = InterviewMaterial(user_id=self.owner, title="其他资料", filename="b.txt", content="另一份项目背景", file_data=b"b", resume_ids=[], project_ids=[])
        self.foreign = InterviewMaterial(user_id=self.other, title="他人资料", filename="c.txt", content="项目背景", file_data=b"c", resume_ids=[], project_ids=[])
        self.session.add_all([self.project, self.resume, self.material, self.unlinked, self.foreign]); self.session.flush()
        self.session.add(InterviewResumeProject(resume_id=self.resume.id, project_id=self.project.id)); self.session.flush()

    async def asyncTearDown(self):
        self.session.close(); self.engine.dispose()

    async def test_links_are_dynamic_and_all_owned_materials_remain_searchable(self):
        created = await create_experience(ExperienceCreate(name=" 项目经历 "), self.user, self.db)
        from uuid import UUID
        experience_id = UUID(created["id"])
        await set_resume_experiences(self.resume.id, ExperienceLinks(experience_ids=[experience_id]), self.user, self.db)
        await set_material_experiences(self.material.id, ExperienceLinks(experience_ids=[experience_id]), self.user, self.db)
        candidates = await collect_evidence(self.db, self.owner, self.project.id)
        materials = {item["title"]: item for item in candidates if item["type"] == "material"}
        self.assertEqual(set(materials), {"关联资料", "其他资料"})
        self.assertTrue(materials["关联资料"]["linked_to_resume"])
        self.assertFalse(materials["其他资料"]["linked_to_resume"])
        await set_material_experiences(self.unlinked.id, ExperienceLinks(experience_ids=[experience_id]), self.user, self.db)
        updated = await collect_evidence(self.db, self.owner, self.project.id)
        self.assertTrue(next(item for item in updated if item["title"] == "其他资料")["linked_to_resume"])
        unscoped = await collect_evidence(self.db, self.owner, None)
        self.assertFalse(any(item.get("linked_to_resume") for item in unscoped))
        listed = await list_experiences(self.user, self.db)
        self.assertEqual(set(listed[0]["material_ids"]), {str(self.material.id), str(self.unlinked.id)})
        with self.assertRaises(NotFoundError):
            await set_material_experiences(self.foreign.id, ExperienceLinks(experience_ids=[experience_id]), self.user, self.db)
        with self.assertRaises(NotFoundError):
            await set_material_experiences(self.material.id, ExperienceLinks(experience_ids=[uuid4()]), self.user, self.db)
        foreign_experience = InterviewExperience(user_id=self.other, name="他人项目", description="")
        self.session.add(foreign_experience); self.session.flush()
        with self.assertRaises(NotFoundError):
            await set_material_experiences(self.material.id, ExperienceLinks(experience_ids=[foreign_experience.id]), self.user, self.db)
        self.assertEqual(len((await list_experiences(self.user, self.db))[0]["material_ids"]), 2)
        await delete_experience(experience_id, self.user, self.db)
        self.assertEqual(await list_experiences(self.user, self.db), [])
        self.assertIsNotNone(self.session.get(InterviewMaterial, self.material.id))
        self.assertIsNotNone(self.session.get(InterviewResume, self.resume.id))

    async def test_create_and_manage_links_from_experience_without_changing_other_experiences(self):
        created = await create_experience(ExperienceCreate(name="项目甲", resume_ids=[self.resume.id], material_ids=[self.material.id]), self.user, self.db)
        other = await create_experience(ExperienceCreate(name="项目乙", resume_ids=[self.resume.id], material_ids=[self.material.id]), self.user, self.db)
        from uuid import UUID
        first_id = UUID(created["id"])
        await set_experience_associations(first_id, ExperienceAssociations(resume_ids=[], material_ids=[self.unlinked.id], expected_resume_ids=[self.resume.id], expected_material_ids=[self.material.id]), self.user, self.db)
        listed = {item["name"]: item for item in await list_experiences(self.user, self.db)}
        self.assertEqual(listed["项目甲"]["resume_ids"], [])
        self.assertEqual(listed["项目甲"]["material_ids"], [str(self.unlinked.id)])
        self.assertEqual(listed["项目乙"]["resume_ids"], [str(self.resume.id)])
        self.assertEqual(listed["项目乙"]["material_ids"], [str(self.material.id)])
        from fastapi import HTTPException
        with self.assertRaises(HTTPException) as conflict:
            await set_experience_associations(first_id, ExperienceAssociations(resume_ids=[], material_ids=[], expected_resume_ids=[self.resume.id], expected_material_ids=[self.material.id]), self.user, self.db)
        self.assertEqual(conflict.exception.status_code, 409)
        with self.assertRaises(NotFoundError):
            await set_experience_associations(first_id, ExperienceAssociations(resume_ids=[], material_ids=[self.foreign.id]), self.user, self.db)
        with self.assertRaises(NotFoundError):
            await create_experience(ExperienceCreate(name="不应创建", material_ids=[self.foreign.id]), self.user, self.db)
        self.assertNotIn("不应创建", {item["name"] for item in await list_experiences(self.user, self.db)})
        self.assertEqual(other["name"], "项目乙")

    async def test_switching_resume_preserves_other_interview_links(self):
        other_project = InterviewProject(user_id=self.owner, company="另一家公司", position="岗位", job_description="职位", interview_record={})
        replacement = InterviewResume(user_id=self.owner, title="新版简历", filename="r2.txt", content="正文", file_data=b"r")
        self.session.add_all([other_project, replacement]); self.session.flush()
        self.resume.project_id = self.project.id
        self.session.add(InterviewResumeProject(resume_id=self.resume.id, project_id=other_project.id)); self.session.flush()
        await set_project_resume(self.project.id, ProjectResumeLink(resume_id=replacement.id), self.user, self.db)
        self.assertEqual(self.resume.project_id, other_project.id)
        self.assertEqual(replacement.project_id, self.project.id)
        await set_project_resume(self.project.id, ProjectResumeLink(resume_id=None), self.user, self.db)
        self.assertIsNone(replacement.project_id)

    def test_keyword_bonus_is_modest_and_requires_a_match(self):
        candidates = [
            {"type": "material", "id": "linked", "title": "资料", "text": "alpha 相关项目方案完整描述", "linked_to_resume": True},
            {"type": "material", "id": "same", "title": "资料", "text": "alpha 其他项目方案完整描述"},
            {"type": "material", "id": "strong", "title": "资料", "text": "alpha beta gamma 项目方案描述"},
            {"type": "material", "id": "irrelevant", "title": "资料", "text": "无关资料", "linked_to_resume": True},
        ]
        with patch.dict("os.environ", {"NEXTROUND_EXPERIENCE_KEYWORD_BONUS": "1"}):
            ranked = rank_evidence("alpha beta gamma", candidates, limit=10)
        self.assertEqual([item["id"] for item in ranked], ["strong", "linked", "same"])

    async def test_vector_bonus_is_applied_before_limit(self):
        candidates = [{"type": "material", "id": name, "title": "资料", "text": text, "linked_to_resume": linked}
                      for name, text, linked in [("linked", "a" * 25, True), ("same", "b" * 25, False), ("strong", "c" * 25, False)]]
        vectors = {content_key(candidates[0]["text"]): [0.8, 0.6], content_key(candidates[1]["text"]): [0.83, 0.55], content_key(candidates[2]["text"]): [0.96, 0.28]}
        with patch("app.services.vector_retrieval.ensure_vectors", new=AsyncMock(return_value=vectors)), \
             patch("app.services.vector_retrieval.embed_texts", return_value=[[1.0, 0.0]]), \
             patch("app.services.vector_retrieval.approximate_keys", return_value=set(vectors)), \
             patch.dict("os.environ", {"NEXTROUND_EXPERIENCE_VECTOR_BONUS": "0.05"}):
            ranked = await rank_vectors(None, self.owner, "query", candidates, limit=2, allow_all=True)
        self.assertEqual([item["id"] for item in ranked], ["strong", "linked"])


if __name__ == "__main__": unittest.main()
