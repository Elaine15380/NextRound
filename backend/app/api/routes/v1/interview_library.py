"""Personal interview projects and answer library."""

import base64
import io
from pathlib import PurePath
from typing import Annotated, Any, Literal
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status

from app.agents.interview_preparation import PreparationQuestions, suggest_questions
from app.agents.interview_sources import SourcedQuestions, summarize_sources
from app.api.deps import CurrentUser, DBSession
from app.api.routes.v1.interview_review import get_review_model
from app.db.models.interview import InterviewAnswerVersion, InterviewFact, InterviewProject, InterviewQuestion, InterviewResume
from sqlalchemy import select
from app.schemas.interview_library import (
    ProjectImageRead, ProjectWithImagesCreate, InterviewRecordRead, InterviewRecordUpdate, QuestionImport, ResumeRead, ResumeUpdate, AnswerVersionCreate, AnswerVersionRead, FactCreate, FactRead, FactUpdate, ProjectCreate, ProjectRead, ProjectUpdate, QuestionCreate, QuestionRead, QuestionUpdate, SuggestQuestionsCreate,
)
from app.schemas.interview_review import ProjectAnswerRevisionCreate
from app.schemas.interview_sources import ConfirmSearchQuestion, QuestionSourceRead, SearchRunRead
from app.services.interview_library import InterviewLibraryService
from app.repositories import interview_library as library_repo
from app.services.interview_document import MAX_DOCUMENT_BYTES, MAX_TEXT_CHARS, extract_interview_document
from starlette.concurrency import run_in_threadpool
from app.services.interview_search import search_interview_sources
from app.services.xiaohongshu_search import login_status as xhs_login_status, login_qrcode as xhs_login_qrcode, refresh_login_qrcode as xhs_refresh_qrcode, search_xiaohongshu_sources
from app.services.interview_search_records import InterviewSearchRecords
from pydantic import BaseModel, Field

router = APIRouter(prefix="/interview-library", tags=["interview-library"])


class SearchResults(BaseModel):
    id: UUID
    sources: list[dict[str, str]]
    questions: SourcedQuestions
    message: str
    retrieved_at: datetime


class XiaohongshuSearchRequest(BaseModel):
    limit: int = Field(default=5, ge=1, le=20)


class RenameTagRequest(BaseModel):
    old_path: str = Field(min_length=1, max_length=50)
    new_name: str = Field(min_length=1, max_length=50)


class ReorderQuestionRequest(BaseModel):
    question_id: UUID
    target_id: UUID
    position: Literal["before", "after"]


class ReorderTagsRequest(BaseModel):
    parent: str = Field(max_length=50)
    paths: list[str] = Field(max_length=5000)


@router.post("/tags/rename")
async def rename_tag(data: RenameTagRequest, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).rename_question_tag(user.id, data.old_path, data.new_name)


@router.get("/tags/order")
async def tag_order(user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).get_tag_order(user.id)


@router.post("/tags/reorder")
async def reorder_tags(data: ReorderTagsRequest, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).reorder_tags(user.id, data.parent, data.paths)


@router.post("/questions/reorder")
async def reorder_questions(data: ReorderQuestionRequest, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).reorder_questions(user.id, data.question_id, data.target_id, data.position)


@router.post("/xiaohongshu/status")
async def xiaohongshu_status(user: CurrentUser):
    return await xhs_login_status()


@router.post("/xiaohongshu/qrcode")
async def xiaohongshu_qrcode(user: CurrentUser, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return await xhs_login_qrcode()


@router.post("/xiaohongshu/refresh")
async def xiaohongshu_refresh(user: CurrentUser, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return await xhs_refresh_qrcode()


@router.get("/resumes", response_model=list[ResumeRead])
async def list_resumes(user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    return await InterviewLibraryService(db).list_resumes(user.id, skip, limit)


@router.post("/resumes", response_model=ResumeRead, status_code=status.HTTP_201_CREATED)
async def create_resume(user: CurrentUser, db: DBSession, file: UploadFile = File(...), title: str = Form(..., min_length=1, max_length=255), content: str | None = Form(None, min_length=1, max_length=20000), project_id: UUID | None = Form(None)):
    data = await file.read(MAX_DOCUMENT_BYTES + 1)
    filename = PurePath((file.filename or "").replace("\\", "/")).name
    if not filename or len(filename) > 255 or not title.strip() or (content is not None and not content.strip()):
        raise HTTPException(status_code=422, detail="请填写简历名称和内容。")
    extracted = await run_in_threadpool(extract_interview_document, data, filename)
    return await InterviewLibraryService(db).create_resume(user.id, {"title": title.strip(), "content": content.strip() if content is not None else extracted, "filename": filename, "file_data": data, "project_id": project_id})


@router.put("/resumes/{resume_id}", response_model=ResumeRead)
async def update_resume(resume_id: UUID, data: ResumeUpdate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).update_resume(user.id, resume_id, data)


@router.get("/resumes/{resume_id}/file")
async def get_resume_file(resume_id: UUID, user: CurrentUser, db: DBSession):
    item = await InterviewLibraryService(db).require_owned(InterviewResume, user.id, resume_id)
    return {"filename": item.filename, "base64": base64.b64encode(item.file_data).decode("ascii"), "content": item.content}


@router.post("/facts", response_model=FactRead, status_code=status.HTTP_201_CREATED)
async def create_fact(data: FactCreate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).create_fact(user.id, data)


@router.get("/facts", response_model=list[FactRead])
async def list_facts(user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    return await InterviewLibraryService(db).list_facts(user.id, skip, limit)


@router.put("/facts/{fact_id}", response_model=FactRead)
async def update_fact(fact_id: UUID, data: FactUpdate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).update_fact(user.id, fact_id, data)


async def validate_jd_images(files: list[UploadFile]) -> list[dict]:
    from PIL import Image, UnidentifiedImageError
    from app.core.exceptions import BadRequestError
    if len(files) > 5:
        raise BadRequestError(message="一次最多添加 5 张图片")
    images = []
    for file in files:
        data = await file.read(MAX_DOCUMENT_BYTES + 1)
        if not data or len(data) > MAX_DOCUMENT_BYTES:
            raise BadRequestError(message="图片为空或超过 10 MB")
        try:
            with Image.open(io.BytesIO(data)) as image:
                formats = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp", "GIF": "image/gif"}
                content_type = formats.get(image.format)
                if content_type is None or image.width * image.height > 20_000_000:
                    raise BadRequestError(message="图片格式不支持或尺寸过大")
                image.verify()
        except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
            raise BadRequestError(message="无法读取图片，请检查文件") from exc
        filename = PurePath((file.filename or "JD图片").replace("\\", "/")).name[:255] or "JD图片"
        images.append({"filename": filename, "content_type": content_type, "file_data": data})
    return images


@router.post("/projects/with-images", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
async def create_project_with_images(user: CurrentUser, db: DBSession, company: str = Form(..., min_length=1, max_length=255), position: str = Form(..., min_length=1, max_length=255), job_description: str = Form("", max_length=20000), resume_id: UUID | None = Form(None), files: list[UploadFile] = File(default=[])):
    from app.core.exceptions import BadRequestError
    if not company.strip() or not position.strip():
        raise BadRequestError(message="请填写公司和岗位")
    data = ProjectWithImagesCreate(company=company, position=position, job_description=job_description, resume_id=resume_id)
    images = await validate_jd_images(files)
    if not data.job_description and not images:
        raise BadRequestError(message="请填写岗位描述或添加 JD 图片")
    service = InterviewLibraryService(db)
    project = await service.create_project(user.id, data)
    project.jd_ocr_pending = await service.add_project_images(user.id, project.id, images)
    return project


@router.post("/projects", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
async def create_project(data: ProjectCreate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).create_project(user.id, data)


@router.get("/projects", response_model=list[ProjectRead])
async def list_projects(user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    return await InterviewLibraryService(db).list_projects(user.id, skip, limit)


@router.get("/projects/{project_id}", response_model=ProjectRead)
async def get_project(project_id: UUID, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).get_project(user.id, project_id)


@router.patch("/projects/{project_id}", response_model=ProjectRead)
async def update_project(project_id: UUID, data: ProjectUpdate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).update_project(user.id, project_id, data)


@router.get("/projects/{project_id}/jd-images", response_model=list[ProjectImageRead])
async def list_jd_images(project_id: UUID, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).list_project_images(user.id, project_id)


@router.get("/projects/{project_id}/jd-images/{image_id}")
async def get_jd_image(project_id: UUID, image_id: UUID, user: CurrentUser, db: DBSession):
    image = await InterviewLibraryService(db).get_project_image(user.id, project_id, image_id)
    return {"filename": image.filename, "content_type": image.content_type, "base64": base64.b64encode(image.file_data).decode("ascii")}


@router.put("/projects/{project_id}/jd", response_model=ProjectRead)
async def update_project_jd(project_id: UUID, user: CurrentUser, db: DBSession, job_description: str = Form("", max_length=20000), files: list[UploadFile] = File(default=[])):
    from app.core.exceptions import BadRequestError
    service = InterviewLibraryService(db)
    project = await service.get_project(user.id, project_id)
    images = await validate_jd_images(files)
    if not job_description.strip() and not images and not await service.list_project_images(user.id, project_id):
        raise BadRequestError(message="请填写岗位描述或添加 JD 图片")
    failed = await service.add_project_images(user.id, project_id, images)
    updated = await library_repo.update(db, project, {"job_description": job_description.strip()})
    updated.jd_ocr_pending = failed
    return updated


@router.get("/projects/{project_id}/record", response_model=InterviewRecordRead)
async def get_interview_record(project_id: UUID, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).get_interview_record(user.id, project_id)


@router.put("/projects/{project_id}/record", response_model=InterviewRecordRead)
async def update_interview_record(project_id: UUID, data: InterviewRecordUpdate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).update_interview_record(user.id, project_id, data)


@router.get("/projects/{project_id}/answers", response_model=list[AnswerVersionRead])
async def list_project_answers(project_id: UUID, user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    return await InterviewLibraryService(db).list_project_answers(user.id, project_id, skip, limit)


@router.get("/projects/{project_id}/jd-context")
async def project_jd_context(project_id: UUID, user: CurrentUser, db: DBSession):
    service = InterviewLibraryService(db)
    project = await service.get_project(user.id, project_id)
    if not project.job_description.strip() and not await service.list_project_images(user.id, project_id):
        return {"job_description": ""}
    return {"job_description": await service.get_effective_jd(user.id, project_id)}


@router.post("/projects/{project_id}/suggest-questions", response_model=PreparationQuestions)
async def prepare_questions(project_id: UUID, data: SuggestQuestionsCreate, user: CurrentUser, db: DBSession, model: Annotated[Any, Depends(get_review_model)]):
    service = InterviewLibraryService(db)
    jd = await service.get_effective_jd(user.id, project_id)
    facts = [await service.require_owned(InterviewFact, user.id, fact_id) for fact_id in data.fact_ids]
    resume = await service.require_owned(InterviewResume, user.id, data.resume_id) if data.resume_id else await service.get_project_resume(user.id, project_id)
    try:
        return await suggest_questions(model, jd, [fact.content for fact in facts], resume.content if resume else None)
    except Exception as exc:
        raise HTTPException(status_code=502, detail="问题生成暂时不可用，请稍后重试。") from exc


@router.post("/projects/{project_id}/revise")
async def revise_project_answer(project_id: UUID, data: ProjectAnswerRevisionCreate, user: CurrentUser, db: DBSession, model: Annotated[Any, Depends(get_review_model)]):
    from app.agents.interview_revision import run_interview_revision
    from app.schemas.interview_review import InterviewAnswerRevisionCreate
    jd = await InterviewLibraryService(db).get_effective_jd(user.id, project_id)
    revision = InterviewAnswerRevisionCreate(job_description=jd, **data.model_dump())
    try:
        return await run_interview_revision(revision, model)
    except Exception as exc:
        raise HTTPException(status_code=502, detail="回答改写暂时不可用，请稍后重试。") from exc


@router.post("/projects/{project_id}/search-questions", response_model=SearchResults)
async def search_questions(project_id: UUID, user: CurrentUser, db: DBSession, model: Annotated[Any, Depends(get_review_model)]):
    project = await InterviewLibraryService(db).get_project(user.id, project_id)
    sources = await search_interview_sources(project.company, project.position)
    if sources:
        try:
            questions = await summarize_sources(model, sources)
        except Exception as exc:
            raise HTTPException(status_code=502, detail="面经摘要整理失败，请稍后重试。") from exc
    else:
        questions = SourcedQuestions(questions=[])
    run = await InterviewSearchRecords(db).create_run(user.id, project_id, sources, [q.model_dump() for q in questions.questions])
    message = "摘要引用数不代表真实面试频率，来源及问题相关性均需打开原文核实。" if sources else "未取得面经结果，可能是搜索引擎暂时限制访问或没有匹配内容，请稍后重试。"
    return SearchResults(id=run.id, sources=sources, questions=questions, message=message, retrieved_at=run.created_at)


@router.post("/projects/{project_id}/xiaohongshu-search", response_model=SearchResults)
async def search_xiaohongshu(project_id: UUID, data: XiaohongshuSearchRequest, user: CurrentUser, db: DBSession, model: Annotated[Any, Depends(get_review_model)]):
    project = await InterviewLibraryService(db).get_project(user.id, project_id)
    sources = await search_xiaohongshu_sources(project.company, project.position, data.limit)
    if sources:
        try:
            questions = await summarize_sources(model, sources)
            questions.questions = [question for question in questions.questions if question.evidence]
        except Exception as exc:
            raise HTTPException(status_code=502, detail="小红书面经整理失败，请稍后重试。") from exc
    else:
        questions = SourcedQuestions(questions=[])
    run = await InterviewSearchRecords(db).create_run(user.id, project_id, sources, [q.model_dump() for q in questions.questions])
    message = f"小红书检索取得 {len(sources)} 条可用笔记正文。引用数不代表真实面试频率，请打开原文核实。" if sources else "没有获取到可用的笔记正文；可能没有匹配结果或内容暂不可访问。"
    return SearchResults(id=run.id, sources=sources, questions=questions, message=message, retrieved_at=run.created_at)


@router.get("/projects/{project_id}/search-runs", response_model=list[SearchRunRead])
async def list_search_runs(project_id: UUID, user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    return await InterviewSearchRecords(db).list_runs(user.id, project_id, skip, limit)


@router.get("/search-runs/{run_id}", response_model=SearchRunRead)
async def get_search_run(run_id: UUID, user: CurrentUser, db: DBSession):
    return await InterviewSearchRecords(db).get_run(user.id, run_id)


@router.post("/search-runs/{run_id}/confirm", response_model=QuestionRead, status_code=201)
async def confirm_search_question(run_id: UUID, data: ConfirmSearchQuestion, user: CurrentUser, db: DBSession):
    return await InterviewSearchRecords(db).confirm(user.id, run_id, data)


@router.get("/questions/{question_id}/sources", response_model=list[QuestionSourceRead])
async def question_sources(question_id: UUID, user: CurrentUser, db: DBSession):
    return await InterviewSearchRecords(db).list_sources(user.id, question_id)


@router.get("/answers", response_model=list[AnswerVersionRead])
async def list_library_answers(user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    """Read the owner's answer versions for the continuous question-library view."""
    from app.repositories import interview_library as repo
    return await repo.list_owned(db, InterviewAnswerVersion, user.id, skip=skip, limit=limit)


@router.post("/questions", response_model=QuestionRead, status_code=status.HTTP_201_CREATED)
async def create_question(data: QuestionCreate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).create_question(user.id, data)


@router.get("/questions", response_model=list[QuestionRead])
async def list_questions(user: CurrentUser, db: DBSession, category: str | None = Query(default=None, max_length=100), skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    return await InterviewLibraryService(db).list_questions(user.id, category, skip, limit)


@router.post("/questions/import", response_model=list[QuestionRead], status_code=status.HTTP_201_CREATED)
async def import_questions(data: QuestionImport, user: CurrentUser, db: DBSession):
    from app.schemas.interview_library import QuestionCreate, AnswerVersionCreate
    service = InterviewLibraryService(db)
    created = []
    for entry in data.questions:
        question = await service.create_question(user.id, QuestionCreate(content=entry.content, category="通用" if data.source == "用户添加" else "导入", tags=entry.tags, source=data.source))
        if entry.answer.strip():
            await service.create_answer(user.id, question.id, AnswerVersionCreate(title="导入版", content=entry.answer))
        created.append(question)
    return created


@router.get("/questions/export")
async def export_questions(user: CurrentUser, db: DBSession):
    questions = (await db.execute(select(InterviewQuestion).where(InterviewQuestion.user_id == user.id).order_by(InterviewQuestion.sort_order.asc().nulls_first(), InterviewQuestion.created_at.desc(), InterviewQuestion.id.desc()))).scalars().all()
    projects = (await db.execute(select(InterviewProject).where(InterviewProject.user_id == user.id))).scalars().all()
    answers = (await db.execute(select(InterviewAnswerVersion).where(InterviewAnswerVersion.user_id == user.id).order_by(InterviewAnswerVersion.created_at.desc(), InterviewAnswerVersion.id.desc()))).scalars().all()
    project_names = {p.id: f"{p.company} · {p.position}" for p in projects}
    answers_by_question = {}
    for answer in answers:
        answers_by_question.setdefault(answer.question_id, []).append(answer)
    lines = ["# 面试问题库", ""]
    for question in questions:
        lines.extend([f"## {question.content.replace(chr(10), ' ')}", ""])
        if "\n" in question.content:
            lines.extend(["问题原文：", "", question.content, ""])
        if question.tags:
            lines.extend(["标签：" + " ".join(f"#{tag}" for tag in question.tags), ""])
        lines.extend([f"分类：{question.category}　来源：{question.source}", ""])
        if question.source_url:
            lines.extend([f"来源链接：{question.source_url}", ""])
        for answer in answers_by_question.get(question.id, []):
            context = project_names.get(answer.project_id, "关联岗位") if answer.project_id else "基础版"
            lines.extend([f"### {answer.title.replace(chr(10), ' ')}（{context}）", "", answer.content, ""])
    return {"markdown": "\n".join(lines)}


@router.get("/questions/{question_id}", response_model=QuestionRead)
async def get_question(question_id: UUID, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).get_question(user.id, question_id)


@router.patch("/questions/{question_id}", response_model=QuestionRead)
async def update_question(question_id: UUID, data: QuestionUpdate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).update_question(user.id, question_id, data)


@router.post("/questions/{question_id}/answers", response_model=AnswerVersionRead, status_code=status.HTTP_201_CREATED)
async def create_answer(question_id: UUID, data: AnswerVersionCreate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).create_answer(user.id, question_id, data)


@router.get("/questions/{question_id}/answers", response_model=list[AnswerVersionRead])
async def list_answers(question_id: UUID, user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    return await InterviewLibraryService(db).list_answers(user.id, question_id, skip, limit)


@router.get("/questions/{question_id}/answers/{answer_id}", response_model=AnswerVersionRead)
async def get_answer(question_id: UUID, answer_id: UUID, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).get_answer(user.id, question_id, answer_id)
