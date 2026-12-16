"""Export scoped business rows and attachments after matching a frozen evaluation snapshot."""

import asyncio
import base64
import hashlib
import json
import sys
from collections import Counter
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import inspect, select, text

from app.db.models.interview import InterviewAnswerVersion, InterviewMaterial, InterviewProject, InterviewProjectImage, InterviewQuestion, InterviewResume, InterviewResumeProject, InterviewSession
from app.db.session import async_session_maker, engine
from app.services.interview_library import InterviewLibraryService
from app.services.interview_retrieval import collect_evidence


def encode(value):
    if isinstance(value, bytes):
        return {"base64": base64.b64encode(value).decode("ascii")}
    if isinstance(value, (UUID, datetime)):
        return str(value)
    return value


def row(model):
    return {column.key: encode(getattr(model, column.key)) for column in inspect(model).mapper.column_attrs}


def signatures(corpus):
    return Counter((item["type"], item["id"], item["title"], item["text"]) for item in corpus)


async def main():
    snapshot = json.load(sys.stdin)
    if "evaluation" in snapshot or "ground_truth" in snapshot:
        raise ValueError("评分数据不能进入环境快照")
    payload = {key: snapshot[key] for key in ("scope", "task_input", "retrievable_corpus", "review_only_personal_facts")}
    actual_hash = hashlib.sha256(json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    if actual_hash != snapshot["content_sha256"]:
        raise ValueError("评测快照哈希不匹配")
    scope = snapshot["scope"]
    user, project_id = UUID(scope["user_id"]), UUID(scope["project_id"])
    resume_id = UUID(scope["resume_id"])
    async with async_session_maker() as db:
        try:
            await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            service = InterviewLibraryService(db)
            project = await service.require_owned(InterviewProject, user, project_id)
            images = await service.list_project_images(user, project_id)
            if any(image.extracted_text is None for image in images):
                raise ValueError("JD 图片缺少已缓存文本")
            images = (await db.execute(select(InterviewProjectImage).where(InterviewProjectImage.user_id == user, InterviewProjectImage.project_id == project_id).order_by(InterviewProjectImage.created_at, InterviewProjectImage.id).execution_options(populate_existing=True))).scalars().all()
            current = await collect_evidence(db, user, project_id, pinned_resume_id=resume_id, use_linked_resume=False, include_jd=False)
            if signatures(current) != signatures(snapshot["retrievable_corpus"]):
                raise ValueError("当前知识范围与冻结快照不一致，拒绝导出")
            if await service.get_effective_jd(user, project_id, allow_empty=True) != snapshot["task_input"]["jd"]:
                raise ValueError("当前 JD 与快照不同")
            questions = (await db.execute(select(InterviewQuestion).where(InterviewQuestion.user_id == user))).scalars().all()
            answers = (await db.execute(select(InterviewAnswerVersion).where(InterviewAnswerVersion.user_id == user, (InterviewAnswerVersion.project_id.is_(None) | (InterviewAnswerVersion.project_id == project_id))))).scalars().all()
            question = next((item for item in questions if str(item.id) == scope["question_id"]), None)
            answer = next((item for item in answers if str(item.id) == scope["answer_id"]), None)
            if question is None or question.content != snapshot["task_input"]["question"]:
                raise ValueError("当前问题与快照不同")
            if answer is None or answer.question_id != question.id or answer.content != snapshot["task_input"]["original_answer"]:
                raise ValueError("当前原始回答与快照不同")
            wanted = {UUID(item["id"]) for item in current if item["type"] == "material"}
            materials = (await db.execute(select(InterviewMaterial).where(InterviewMaterial.user_id == user, InterviewMaterial.id.in_(wanted)))).scalars().all()
            resume = await service.require_owned(InterviewResume, user, resume_id)
            sessions = (await db.execute(select(InterviewSession).where(InterviewSession.user_id == user, InterviewSession.project_id == project_id))).scalars().all()
            session_ids = {session.id for session in sessions}
            if any(answer.source_session_id and answer.source_session_id not in session_ids for answer in answers):
                raise ValueError("存在跨岗位回答来源，需先明确恢复范围")
            relationships = (await db.execute(select(InterviewResumeProject).where(InterviewResumeProject.resume_id == resume_id, InterviewResumeProject.project_id == project_id))).scalars().all()
            if len(relationships) != 1:
                raise ValueError("快照岗位没有唯一的简历绑定")
            data = {"format_version": 1, "source_snapshot_id": snapshot["snapshot_id"], "source_content_sha256": snapshot["content_sha256"],
                    "exported_at": datetime.now(timezone.utc).isoformat(), "scope": scope,
                    "records": {"project": [row(project)], "images": [row(item) for item in images], "resume": [row(resume)],
                                "resume_project": [row(item) for item in relationships], "questions": [row(item) for item in questions],
                                "answers": [row(item) for item in answers], "materials": [row(item) for item in materials], "sessions": [row(item) for item in sessions]},
                    "expected_corpus": current, "task_input": snapshot["task_input"]}
            canonical = json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
            data["environment_sha256"] = hashlib.sha256(canonical).hexdigest()
            print(json.dumps(data, ensure_ascii=False))
        finally:
            await db.rollback()
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
