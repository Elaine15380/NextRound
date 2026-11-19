"""Personal interview projects and answer library."""

import base64
from pathlib import PurePath
from typing import Annotated, Any
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status

from app.agents.interview_preparation import PreparationQuestions, suggest_questions
from app.agents.interview_sources import SourcedQuestions, summarize_sources
from app.api.deps import CurrentUser, DBSession
from app.api.routes.v1.interview_review import get_review_model
from app.db.models.interview import InterviewAnswerVersion, InterviewFact, InterviewProject, InterviewQuestion, InterviewResume
from sqlalchemy import select
from app.schemas.interview_library import (
    QuestionImport, ResumeRead, ResumeUpdate, AnswerVersionCreate, AnswerVersionRead, FactCreate, FactRead, FactUpdate, ProjectCreate, ProjectRead, ProjectUpdate, QuestionCreate, QuestionRead, QuestionUpdate, SuggestQuestionsCreate,
)
from app.schemas.interview_sources import ConfirmSearchQuestion, QuestionSourceRead, SearchRunRead
from app.services.interview_library import InterviewLibraryService
from app.services.interview_document import MAX_DOCUMENT_BYTES, extract_interview_document
from starlette.concurrency import run_in_threadpool
from app.services.interview_search import search_interview_sources
from app.services.interview_search_records import InterviewSearchRecords
from pydantic import BaseModel

router = APIRouter(prefix="/interview-library", tags=["interview-library"])


class SearchResults(BaseModel):
    id: UUID
    sources: list[dict[str, str]]
    questions: SourcedQuestions
    message: str
    retrieved_at: datetime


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
    return {"filename": item.filename, "base64": base64.b64encode(item.file_data).decode("ascii")}


@router.post("/facts", response_model=FactRead, status_code=status.HTTP_201_CREATED)
async def create_fact(data: FactCreate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).create_fact(user.id, data)


@router.get("/facts", response_model=list[FactRead])
async def list_facts(user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    return await InterviewLibraryService(db).list_facts(user.id, skip, limit)


@router.put("/facts/{fact_id}", response_model=FactRead)
async def update_fact(fact_id: UUID, data: FactUpdate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).update_fact(user.id, fact_id, data)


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


@router.get("/projects/{project_id}/answers", response_model=list[AnswerVersionRead])
async def list_project_answers(project_id: UUID, user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    return await InterviewLibraryService(db).list_project_answers(user.id, project_id, skip, limit)


@router.post("/projects/{project_id}/suggest-questions", response_model=PreparationQuestions)
async def prepare_questions(project_id: UUID, data: SuggestQuestionsCreate, user: CurrentUser, db: DBSession, model: Annotated[Any, Depends(get_review_model)]):
    service = InterviewLibraryService(db)
    project = await service.get_project(user.id, project_id)
    facts = [await service.require_owned(InterviewFact, user.id, fact_id) for fact_id in data.fact_ids]
    resume = await service.require_owned(InterviewResume, user.id, data.resume_id) if data.resume_id else None
    if resume and resume.project_id not in (None, project_id):
        raise HTTPException(status_code=400, detail="所选简历关联了其他岗位。")
    try:
        return await suggest_questions(model, project.job_description, [fact.content for fact in facts], resume.content if resume else None)
    except Exception as exc:
        raise HTTPException(status_code=502, detail="问题生成暂时不可用，请稍后重试。") from exc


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
    return SearchResults(id=run.id, sources=sources, questions=questions, message="摘要引用数不代表真实面试频率，来源及问题相关性均需打开原文核实。", retrieved_at=run.created_at)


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
    questions = (await db.execute(select(InterviewQuestion).where(InterviewQuestion.user_id == user.id).order_by(InterviewQuestion.created_at.desc(), InterviewQuestion.id.desc()))).scalars().all()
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
