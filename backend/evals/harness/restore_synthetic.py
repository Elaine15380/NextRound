"""Restore a deliberately synthetic fixture, and only into the isolated eval DB."""

import argparse
import asyncio
import hashlib
import json
import os
from pathlib import Path
from uuid import uuid4

from sqlalchemy import select, text

from app.db.models.interview import InterviewAnswerVersion, InterviewMaterial, InterviewProject, InterviewQuestion, InterviewResume, InterviewResumeProject
from app.db.models.user import User
from app.db.session import async_session_maker, engine
from app.services.interview_retrieval import collect_evidence


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("fixture", type=Path)
    args = parser.parse_args()
    raw = args.fixture.read_bytes()
    data = json.loads(raw)
    if data.get("kind") != "synthetic" or os.getenv("EVAL_SYNTHETIC_RESTORE") != "yes":
        raise ValueError("仅允许显式授权的合成数据测试")
    if os.getenv("POSTGRES_HOST") != "db" or os.getenv("POSTGRES_DB") != "nextround_eval" or os.getenv("POSTGRES_USER") != "eval_app":
        raise ValueError("数据库配置不符合隔离要求")
    if set(data) != {"kind", "snapshot_id", "project", "resume", "material", "question", "answer"}:
        raise ValueError("合成快照字段不匹配；禁止导入评分参考")
    async with async_session_maker() as db:
        try:
            identity = (await db.execute(text("select current_database(), current_user, current_setting('transaction_read_only')"))).one()
            marker = (await db.execute(text("select id from public.evaluation_safety_marker"))).scalar_one()
            if identity != ("nextround_eval", "eval_app", "off") or marker != "nextround-evaluation-only":
                raise ValueError("拒绝非评测数据库")
            user_id, project_id, resume_id, question_id, answer_id, material_id = [uuid4() for _ in range(6)]
            db.add(User(id=user_id, email=f"{user_id}@synthetic.invalid", full_name="合成测试", is_active=True))
            await db.flush()
            db.add(InterviewProject(id=project_id, user_id=user_id, interview_record={}, **data["project"]))
            await db.flush()
            db.add(InterviewResume(id=resume_id, user_id=user_id, project_id=project_id, filename="synthetic.txt", file_data=data["resume"]["content"].encode(), **data["resume"]))
            db.add(InterviewQuestion(id=question_id, user_id=user_id, category="测试", source="合成", tags=[], **data["question"]))
            await db.flush()
            db.add(InterviewResumeProject(resume_id=resume_id, project_id=project_id))
            db.add(InterviewMaterial(id=material_id, user_id=user_id, filename="synthetic.txt", file_data=data["material"]["content"].encode(), project_ids=[str(project_id)], resume_ids=[], **data["material"]))
            db.add(InterviewAnswerVersion(id=answer_id, user_id=user_id, project_id=None, question_id=question_id, **data["answer"]))
            await db.flush()
            actual = await collect_evidence(db, user_id, project_id, pinned_resume_id=resume_id, use_linked_resume=False, include_jd=True)
            expected = {("job_description", data["project"]["job_description"]), ("resume", data["resume"]["content"]), ("material", data["material"]["content"]), ("question", data["question"]["content"]), ("answer", data["answer"]["content"])}
            found = {(item["type"], item["text"]) for item in actual}
            if found != expected or len(actual) != len(expected):
                raise ValueError("合成候选知识内容不一致，事务回滚")
            await db.commit()
            print(json.dumps({"status": "synthetic_pass", "snapshot_id": data["snapshot_id"], "snapshot_sha256": hashlib.sha256(raw).hexdigest(), "synthetic_user_id": str(user_id), "candidate_count": len(actual)}, ensure_ascii=False))
        except BaseException:
            await db.rollback()
            raise
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
