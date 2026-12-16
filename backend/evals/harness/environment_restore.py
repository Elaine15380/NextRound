"""Restore a reviewed environment snapshot into the dedicated evaluation DB only."""

import argparse
import asyncio
import base64
import hashlib
import json
import os
from collections import Counter
from datetime import datetime
from pathlib import Path
from uuid import UUID, uuid4

from sqlalchemy import inspect, select, text

from app.core.security import get_password_hash
from app.db.models.interview import InterviewAnswerVersion, InterviewMaterial, InterviewProject, InterviewProjectImage, InterviewQuestion, InterviewResume, InterviewResumeProject, InterviewSession
from app.db.models.user import User
from app.db.session import async_session_maker, engine
from app.services.interview_library import InterviewLibraryService
from app.services.interview_retrieval import collect_evidence


MODELS = {"project": InterviewProject, "images": InterviewProjectImage, "resume": InterviewResume,
          "resume_project": InterviewResumeProject, "questions": InterviewQuestion,
          "sessions": InterviewSession, "answers": InterviewAnswerVersion, "materials": InterviewMaterial}
ORDER = ("project", "images", "resume", "resume_project", "questions", "sessions", "answers", "materials")


def verify_bundle(bundle, approval):
    fields = dict(bundle)
    claimed = fields.pop("environment_sha256")
    actual = hashlib.sha256(json.dumps(fields, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    if actual != claimed or approval.get("environment_sha256") != claimed:
        raise ValueError("环境快照哈希不一致")
    if approval.get("status") != "approved" or approval.get("source_snapshot_id") != bundle["source_snapshot_id"]:
        raise ValueError("缺少对本快照知识范围的明确审核")
    if set(bundle["records"]) != set(ORDER) or any(key in bundle for key in ("evaluation", "ground_truth", "rubric")):
        raise ValueError("环境快照包含未知对象或评分参考")
    expected = Counter((item["type"], item["id"], item["title"], hashlib.sha256(item["text"].encode()).hexdigest()) for item in bundle["expected_corpus"])
    allowed = Counter((item["type"], item["id"], item["title"], item["sha256"]) for item in approval.get("allowed_corpus", []))
    if expected != allowed:
        raise ValueError("知识范围与人工批准清单不一致")
    excluded = {(item["type"], item["id"]) for item in approval.get("excluded", [])}
    if any((item["type"], item["id"]) in excluded for item in bundle["expected_corpus"]):
        raise ValueError("知识范围包含明确排除的对象")
    for record_group, source_type in (("resume", "resume"), ("questions", "question"), ("answers", "answer"), ("materials", "material")):
        allowed_ids = {item["id"] for item in bundle["expected_corpus"] if item["type"] == source_type}
        if any(record["id"] not in allowed_ids for record in bundle["records"][record_group]):
            raise ValueError("包含不在批准范围内的业务对象")


def restore_values(model, record, mapping, source_user, target_user, scope, changes):
    columns = {column.key: column for column in inspect(model).columns}
    if set(record) - set(columns):
        raise ValueError("未知数据库字段")
    result = {}
    for name, value in record.items():
        column = columns[name]
        if name == "user_id":
            if value != source_user:
                raise ValueError("跨用户对象")
            value = target_user
        elif name in ("id", "question_id", "resume_id", "project_id", "session_id", "source_session_id") and value:
            if value not in mapping:
                if model is InterviewResume and name == "project_id":
                    changes.append("简历旧版 project_id 指向范围外岗位，恢复为 null；目标岗位通过关联表保留。")
                    value = None
                else:
                    raise ValueError("快照缺少关联对象")
            else:
                value = mapping[value]
        elif name in ("project_ids", "resume_ids"):
            dropped = [item for item in (value or []) if item not in mapping]
            if dropped:
                changes.append("素材范围外岗位或简历关联未恢复，目标岗位与简历关联已映射。")
            value = [str(mapping[item]) for item in (value or []) if item in mapping]
        elif name == "question_links" and value:
            value = {key: str(mapping[item]) for key, item in value.items() if item in mapping}
        elif isinstance(value, dict) and set(value) == {"base64"}:
            value = base64.b64decode(value["base64"], validate=True)
        elif value is not None:
            try:
                target_type = column.type.python_type
            except (AttributeError, NotImplementedError):
                target_type = None
            if target_type is datetime:
                value = datetime.fromisoformat(value)
            elif target_type is UUID and not isinstance(value, UUID):
                value = UUID(value)
        result[name] = value
    return result


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("bundle", type=Path)
    parser.add_argument("approval", type=Path)
    args = parser.parse_args()
    bundle = json.loads(args.bundle.read_text(encoding="utf-8"))
    approval = json.loads(args.approval.read_text(encoding="utf-8"))
    verify_bundle(bundle, approval)
    if os.getenv("EVAL_RESTORE_ALLOWED") != "yes" or os.getenv("POSTGRES_HOST") != "db" or os.getenv("POSTGRES_DB") != "nextround_eval" or os.getenv("POSTGRES_USER") != "eval_app":
        raise ValueError("拒绝非评测数据库配置")
    password = os.getenv("EVAL_TEST_PASSWORD", "")
    if len(password) < 16:
        raise ValueError("需要独立评测账号密码")
    records = bundle["records"]
    if len(records["project"]) != 1 or len(records["resume"]) != 1 or len(records["resume_project"]) != 1:
        raise ValueError("每个快照须有唯一目标岗位和简历")
    mapping = {entry["id"]: uuid4() for name in ORDER for entry in records[name] if "id" in entry}
    source_user, target_user = bundle["scope"]["user_id"], uuid4()
    changes = []
    async with async_session_maker() as db:
        try:
            identity = (await db.execute(text("select current_database(), current_user, current_setting('transaction_read_only')"))).one()
            marker = (await db.execute(text("select id from public.evaluation_safety_marker"))).scalar_one()
            if identity != ("nextround_eval", "eval_app", "off") or marker != "nextround-evaluation-only":
                raise ValueError("拒绝非评测数据库")
            db.add(User(id=target_user, email=f"{target_user}@evaluation.invalid", hashed_password=get_password_hash(password), full_name="Pilot", is_active=True))
            await db.flush()
            for name in ORDER:
                model = MODELS[name]
                for record in records[name]:
                    db.add(model(**restore_values(model, record, mapping, source_user, target_user, bundle["scope"], changes)))
                await db.flush()
            project_id, resume_id = mapping[bundle["scope"]["project_id"]], mapping[bundle["scope"]["resume_id"]]
            actual = await collect_evidence(db, target_user, project_id, pinned_resume_id=resume_id, use_linked_resume=False, include_jd=False)
            expected = Counter((item["type"], str(mapping[item["id"]]), item["title"], item["text"]) for item in bundle["expected_corpus"])
            found = Counter((item["type"], item["id"], item["title"], item["text"]) for item in actual)
            service = InterviewLibraryService(db)
            jd = await service.get_effective_jd(target_user, project_id, allow_empty=True)
            if expected != found or jd != bundle["task_input"]["jd"]:
                raise ValueError("恢复后的知识或 JD 与快照不一致，已回滚")
            linked_resume = await service.get_project_resume(target_user, project_id)
            if linked_resume is None or linked_resume.id != resume_id:
                raise ValueError("岗位简历关联不一致，已回滚")
            for group, model in (("resume", InterviewResume), ("materials", InterviewMaterial), ("images", InterviewProjectImage)):
                for original in records[group]:
                    saved = await service.require_owned(model, target_user, mapping[original["id"]])
                    if hashlib.sha256(saved.file_data).digest() != hashlib.sha256(base64.b64decode(original["file_data"]["base64"], validate=True)).digest():
                        raise ValueError("原始附件哈希不一致，已回滚")
            question = await service.require_owned(InterviewQuestion, target_user, mapping[bundle["scope"]["question_id"]])
            answer = await service.require_owned(InterviewAnswerVersion, target_user, mapping[bundle["scope"]["answer_id"]])
            if question.content != bundle["task_input"]["question"] or answer.content != bundle["task_input"]["original_answer"] or answer.question_id != question.id:
                raise ValueError("问题或原始回答不一致，已回滚")
            await db.commit()
            print(json.dumps({"status": "restored", "environment_sha256": bundle["environment_sha256"], "test_user_id": str(target_user), "test_email": f"{target_user}@evaluation.invalid", "mapping": {k: str(v) for k, v in mapping.items()}, "candidate_count": len(actual), "changes": changes}, ensure_ascii=False))
        except BaseException:
            await db.rollback()
            raise
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
