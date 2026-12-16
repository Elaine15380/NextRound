"""Read-only export of evaluation material. Run inside the existing backend environment."""

import argparse
import asyncio
import hashlib
import json
from datetime import datetime, timezone
from uuid import UUID, uuid4

from sqlalchemy import or_, select, text
from sqlalchemy.orm import defer

from app.db.models.interview import (
    InterviewAnswerVersion, InterviewFact, InterviewMaterial, InterviewProject,
    InterviewProjectImage, InterviewQuestion, InterviewResume, InterviewResumeProject,
)
from app.db.session import async_session_maker, engine
from app.services.interview_library import InterviewLibraryService
from app.services.interview_retrieval import collect_evidence


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


async def project_inputs(db, user_id, project):
    service = InterviewLibraryService(db)
    images = await service.list_project_images(user_id, project.id)
    missing = [str(image.id) for image in images if image.extracted_text is None]
    jd = "\n\n".join(part for part in [project.job_description.strip(), *(image.extracted_text or "" for image in images)] if part)
    resume = await service.get_project_resume(user_id, project.id)
    materials = (await db.execute(select(InterviewMaterial).options(defer(InterviewMaterial.file_data)).where(InterviewMaterial.user_id == user_id))).scalars().all()
    available = [item for item in materials if (not item.project_ids and not item.resume_ids) or str(project.id) in item.project_ids or (resume and str(resume.id) in item.resume_ids)]
    return jd, resume, available, missing


async def candidates(db, user_id):
    rows = (await db.execute(select(InterviewAnswerVersion, InterviewQuestion, InterviewProject)
        .join(InterviewQuestion, InterviewQuestion.id == InterviewAnswerVersion.question_id)
        .join(InterviewProject, or_(InterviewProject.id == InterviewAnswerVersion.project_id, InterviewAnswerVersion.project_id.is_(None)))
        .where(InterviewAnswerVersion.user_id == user_id, InterviewQuestion.user_id == user_id, InterviewProject.user_id == user_id)
        .order_by(InterviewAnswerVersion.created_at, InterviewAnswerVersion.id))).all()
    answers = (await db.execute(select(InterviewAnswerVersion).where(InterviewAnswerVersion.user_id == user_id))).scalars().all()
    result = []
    for answer, question, project in rows:
        if not question.content.strip() or not answer.content.strip():
            continue
        jd, resume, materials, missing_images = await project_inputs(db, user_id, project)
        missing = []
        if not jd.strip(): missing.append("岗位 JD 无可用文字")
        if missing_images: missing.append("JD 图片尚无识别文字")
        if not resume or not resume.content.strip(): missing.append("无关联简历文字")
        if not materials: missing.append("无可访问项目资料")
        siblings = [item for item in answers if item.question_id == question.id and item.id != answer.id]
        result.append({"case_id": f"CAND-{len(result) + 1:03}", "user_id": str(user_id), "question_id": str(question.id),
            "answer_id": str(answer.id), "project_id": str(project.id), "position": project.position,
            "question": question.content, "answer_summary": answer.content[:180],
            "accessible_materials": [{"id": str(item.id), "title": item.title} for item in materials],
            "resume_id": str(resume.id) if resume else None, "project_link": "explicit" if answer.project_id else "proposed_unconfirmed", "other_versions": [{"id": str(item.id), "title": item.title, "project_id": str(item.project_id) if item.project_id else None} for item in siblings],
            "historical_versions_note": "同题其他版本，先后和质量需人工确认；同一版本修改不保留历史。",
            "suggested_focus": "事实依据、原意保留、岗位贴合和口述表达，须人工核验",
            "missing": missing, "fact_verification": "pending", "eligible_for_review": not missing})
    return result


async def snapshot(db, user_id, project_id, question_id, answer_id):
    service = InterviewLibraryService(db)
    project = await service.require_owned(InterviewProject, user_id, project_id)
    question = await service.require_owned(InterviewQuestion, user_id, question_id)
    answer = await service.require_owned(InterviewAnswerVersion, user_id, answer_id)
    if answer.question_id != question.id or answer.project_id not in (None, project.id):
        raise ValueError("回答、问题或岗位关联不匹配")
    jd, resume, materials, missing = await project_inputs(db, user_id, project)
    if missing:
        raise ValueError("JD 图片缺少缓存识别文字，无法在只读模式生成完整快照")
    if not jd.strip():
        raise ValueError("岗位没有可用的 JD 文字")
    if not question.content.strip() or not answer.content.strip():
        raise ValueError("问题或回答为空")
    if not resume or not resume.content.strip():
        raise ValueError("岗位没有已关联的简历文字")
    corpus = await collect_evidence(db, user_id, project.id, pinned_resume_id=resume.id, use_linked_resume=False, include_jd=False)
    facts = (await db.execute(select(InterviewFact).where(InterviewFact.user_id == user_id))).scalars().all()
    data = {"format_version": 1, "snapshot_id": str(uuid4()), "exported_at": datetime.now(timezone.utc).isoformat(),
        "scope": {"user_id": str(user_id), "project_id": str(project.id), "resume_id": str(resume.id), "question_id": str(question.id), "answer_id": str(answer.id), "answer_project_id": str(answer.project_id) if answer.project_id else None},
        "task_input": {"company": project.company, "position": project.position, "jd": jd, "question": question.content, "original_answer": answer.content},
        "retrievable_corpus": corpus,
        "review_only_personal_facts": [{"id": str(item.id), "text": item.content, "status": "pending"} for item in facts],
        "notes": ["retrievable_corpus 是业务候选全集，包含同题回答及其他版本，需检查实验污染。", "个人事实表不属于聊天 collect_evidence 范围，仅供人工审核。", "仅保存文本快照，不包含原始二进制文件和向量。"]}
    data["content_sha256"] = hashlib.sha256(encoded({"scope": data["scope"], "task_input": data["task_input"], "retrievable_corpus": data["retrievable_corpus"], "review_only_personal_facts": data["review_only_personal_facts"]})).hexdigest()
    return data


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["candidates", "snapshot"])
    parser.add_argument("--user-id", type=UUID, required=True)
    parser.add_argument("--project-id", type=UUID)
    parser.add_argument("--question-id", type=UUID)
    parser.add_argument("--answer-id", type=UUID)
    args = parser.parse_args()
    if args.mode == "snapshot" and not all((args.project_id, args.question_id, args.answer_id)):
        parser.error("snapshot requires project, question and answer IDs")
    async with async_session_maker() as db:
        try:
            await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            result = await candidates(db, args.user_id) if args.mode == "candidates" else await snapshot(db, args.user_id, args.project_id, args.question_id, args.answer_id)
            print(json.dumps(result, ensure_ascii=False, indent=2))
        finally:
            await db.rollback()
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
