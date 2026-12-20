"""Personal interview projects and answer library."""

import base64
import hashlib
import io
from pathlib import PurePath
from typing import Annotated, Any, Literal
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile, status

from app.agents.interview_preparation import PreparationQuestions, suggest_questions
from app.agents.interview_sources import SourcedQuestions
from app.api.deps import CurrentUser, DBSession
from app.api.routes.v1.interview_review import get_review_model
from app.db.models.interview import InterviewAnswerVersion, InterviewFact, InterviewProject, InterviewQuestion, InterviewResume, InterviewResumeProject, InterviewMaterial, InterviewExperience, InterviewResumeExperience, InterviewMaterialExperience
from sqlalchemy import delete, select
from sqlalchemy.orm import defer
from app.schemas.interview_library import (
    ProjectImageRead, ProjectWithImagesCreate, InterviewRecordRead, InterviewRecordUpdate, QuestionImport, ResumeRead, ResumeUpdate, AnswerVersionCreate, AnswerVersionRead, FactCreate, FactRead, FactUpdate, ProjectCreate, ProjectRead, ProjectUpdate, QuestionCreate, QuestionRead, QuestionUpdate, SuggestQuestionsCreate,
)
from app.schemas.interview_library import AnswerVersionUpdate, answer_version_title
from app.schemas.interview_sources import ConfirmSearchQuestion, QuestionSourceRead, SearchRunRead
from app.services.interview_library import InterviewLibraryService
from app.repositories import interview_library as library_repo
from app.services.interview_document import extract_interview_document
from starlette.concurrency import run_in_threadpool
from app.services.interview_search import search_interview_sources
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


class ClueSearchRequest(BaseModel):
    model_config = {"extra": "forbid"}
    limit: int = Field(default=20, ge=1, le=20)


def retired_xiaohongshu():
    raise HTTPException(status_code=410, detail="小红书自动浏览已停用，请使用“检索面经”查看全网搜索结果。")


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


class MaterialLinks(BaseModel):
    resume_ids: list[UUID] = Field(default_factory=list, max_length=1000)
    project_ids: list[UUID] = Field(default_factory=list, max_length=1000)


class ExperienceInput(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str = ""


class ExperienceAssociations(BaseModel):
    resume_ids: list[UUID]
    material_ids: list[UUID]
    expected_resume_ids: list[UUID] | None = None
    expected_material_ids: list[UUID] | None = None


class ExperienceCreate(ExperienceInput):
    resume_ids: list[UUID] = Field(default_factory=list)
    material_ids: list[UUID] = Field(default_factory=list)


class ExperienceLinks(BaseModel):
    experience_ids: list[UUID] = Field(default_factory=list)


class ProjectResumeLink(BaseModel):
    resume_id: UUID | None = None


class EvidenceQuery(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    project_id: UUID | None = None


class TencentDocsSearch(BaseModel):
    query: str = Field(min_length=1, max_length=100)
    offset: int = Field(default=0, ge=0, le=10000)


class TencentDocsRead(BaseModel):
    file_id: str = Field(min_length=1, max_length=255, pattern=r"^[A-Za-z0-9_-]+$")


class TencentDocsImport(TencentDocsRead):
    material_id: UUID | None = None
    title: str = Field(min_length=1, max_length=200)
    content_hash: str = Field(pattern=r"^[a-f0-9]{64}$")


class FeishuSearch(BaseModel):
    query: str = Field(min_length=1, max_length=30)
    page_token: str = Field(default="", max_length=500)


class FeishuRead(BaseModel):
    url: str = Field(min_length=1, max_length=500)


class FeishuImport(FeishuRead):
    material_id: UUID | None = None
    title: str = Field(min_length=1, max_length=200)
    content_hash: str = Field(pattern=r"^[a-f0-9]{64}$")


async def store_cloud_material(db, user_id, material_id, title, filename, content, source_type, source_ref):
    if material_id:
        item = await InterviewLibraryService(db).require_owned(InterviewMaterial, user_id, material_id)
    else:
        item = InterviewMaterial(user_id=user_id, resume_ids=[], project_ids=[])
        db.add(item)
    item.title, item.filename = title, filename
    item.content, item.file_data = content, content.encode("utf-8")
    item.source_type, item.source_ref = source_type, source_ref
    return item


@router.post("/feishu/search")
async def search_feishu(data: FeishuSearch, user: CurrentUser):
    from app.services.feishu_cli import require_owner, search_documents
    require_owner(user)
    if not data.query.strip():
        raise HTTPException(status_code=422, detail="请输入搜索关键词。")
    return await search_documents(data.query.strip(), data.page_token)


@router.post("/feishu/read")
async def read_feishu(data: FeishuRead, user: CurrentUser):
    from app.services.feishu_cli import read_document, require_owner
    require_owner(user)
    content = await read_document(data.url)
    return {"content": content, "content_hash": hashlib.sha256(content.encode("utf-8")).hexdigest()}


@router.post("/feishu/import", status_code=status.HTTP_201_CREATED)
async def import_feishu(data: FeishuImport, user: CurrentUser, db: DBSession):
    from app.services.feishu_cli import read_document, require_owner
    require_owner(user)
    if not data.title.strip():
        raise HTTPException(status_code=422, detail="文档名称不能为空。")
    content = await read_document(data.url)
    if hashlib.sha256(content.encode("utf-8")).hexdigest() != data.content_hash:
        raise HTTPException(status_code=409, detail="飞书文档内容已变化，请重新预览后导入。")
    item = await store_cloud_material(db, user.id, data.material_id, data.title.strip(), "飞书文档文字快照.md", content, "feishu", data.url)
    await db.flush()
    await db.refresh(item)
    return material_result(item)


@router.post("/tencent-docs/search")
async def search_tencent_docs(data: TencentDocsSearch, user: CurrentUser):
    from app.services.tencent_docs import require_owner, search_documents
    require_owner(user)
    if not data.query.strip():
        raise HTTPException(status_code=422, detail="请输入搜索关键词。")
    return await search_documents(data.query.strip(), data.offset)


@router.post("/tencent-docs/read")
async def read_tencent_doc(data: TencentDocsRead, user: CurrentUser):
    from app.services.tencent_docs import read_document, require_owner
    require_owner(user)
    content = await read_document(data.file_id)
    return {"content": content, "content_hash": hashlib.sha256(content.encode("utf-8")).hexdigest()}


@router.post("/tencent-docs/import", status_code=status.HTTP_201_CREATED)
async def import_tencent_doc(data: TencentDocsImport, user: CurrentUser, db: DBSession):
    from app.services.tencent_docs import read_document, require_owner
    require_owner(user)
    title = data.title.strip()
    if not title:
        raise HTTPException(status_code=422, detail="文档名称不能为空。")
    content = await read_document(data.file_id)
    if hashlib.sha256(content.encode("utf-8")).hexdigest() != data.content_hash:
        raise HTTPException(status_code=409, detail="腾讯文档内容已变化，请重新预览后导入。")
    # This is a text snapshot, not the original Tencent document or formatting.
    item = await store_cloud_material(db, user.id, data.material_id, title, "腾讯文档文字快照.md", content, "tencent", data.file_id)
    await db.flush()
    await db.refresh(item)
    return material_result(item)


@router.post("/evidence/search")
async def search_evidence(data: EvidenceQuery, user: CurrentUser, db: DBSession):
    from app.services.interview_retrieval import retrieve_evidence
    return await retrieve_evidence(db, user.id, data.query, data.project_id)


@router.get("/experiences")
async def list_experiences(user: CurrentUser, db: DBSession):
    experiences = (await db.execute(select(InterviewExperience).where(InterviewExperience.user_id == user.id).order_by(InterviewExperience.created_at, InterviewExperience.id))).scalars().all()
    resume_links = (await db.execute(select(InterviewResumeExperience.experience_id, InterviewResumeExperience.resume_id, InterviewResume.title).join(InterviewExperience, InterviewExperience.id == InterviewResumeExperience.experience_id).join(InterviewResume, InterviewResume.id == InterviewResumeExperience.resume_id).where(InterviewExperience.user_id == user.id, InterviewResume.user_id == user.id))).all()
    material_links = (await db.execute(select(InterviewMaterialExperience.experience_id, InterviewMaterialExperience.material_id, InterviewMaterial.title).join(InterviewExperience, InterviewExperience.id == InterviewMaterialExperience.experience_id).join(InterviewMaterial, InterviewMaterial.id == InterviewMaterialExperience.material_id).where(InterviewExperience.user_id == user.id, InterviewMaterial.user_id == user.id))).all()
    return [{"id": str(item.id), "name": item.name, "description": item.description,
             "resume_ids": [str(link.resume_id) for link in resume_links if link.experience_id == item.id],
             "material_ids": [str(link.material_id) for link in material_links if link.experience_id == item.id],
             "resumes": [{"id": str(link.resume_id), "title": link.title} for link in resume_links if link.experience_id == item.id],
             "materials": [{"id": str(link.material_id), "title": link.title} for link in material_links if link.experience_id == item.id]} for item in experiences]


@router.post("/experiences", status_code=status.HTTP_201_CREATED)
async def create_experience(data: ExperienceCreate, user: CurrentUser, db: DBSession):
    if not data.name.strip():
        raise HTTPException(status_code=422, detail="请填写项目经历名称。")
    service = InterviewLibraryService(db)
    resume_ids = list(dict.fromkeys(data.resume_ids))
    material_ids = list(dict.fromkeys(data.material_ids))
    for resume_id in resume_ids:
        await service.require_owned(InterviewResume, user.id, resume_id)
    for material_id in material_ids:
        await service.require_owned(InterviewMaterial, user.id, material_id)
    item = InterviewExperience(user_id=user.id, name=data.name.strip(), description=data.description.strip())
    db.add(item)
    await db.flush()
    for resume_id in resume_ids:
        db.add(InterviewResumeExperience(resume_id=resume_id, experience_id=item.id))
    for material_id in material_ids:
        db.add(InterviewMaterialExperience(material_id=material_id, experience_id=item.id))
    await db.flush()
    return {"id": str(item.id), "name": item.name, "description": item.description,
            "resume_ids": [str(value) for value in resume_ids], "material_ids": [str(value) for value in material_ids]}


@router.put("/experiences/{experience_id}")
async def update_experience(experience_id: UUID, data: ExperienceInput, user: CurrentUser, db: DBSession):
    item = await InterviewLibraryService(db).require_owned(InterviewExperience, user.id, experience_id)
    if not data.name.strip():
        raise HTTPException(status_code=422, detail="请填写项目经历名称。")
    item.name, item.description = data.name.strip(), data.description.strip()
    await db.flush()
    return {"id": str(item.id), "name": item.name, "description": item.description}


@router.put("/experiences/{experience_id}/links")
async def set_experience_associations(experience_id: UUID, data: ExperienceAssociations, user: CurrentUser, db: DBSession):
    service = InterviewLibraryService(db)
    item = (await db.execute(select(InterviewExperience).where(InterviewExperience.id == experience_id, InterviewExperience.user_id == user.id).with_for_update())).scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=404, detail="项目经历不存在")
    resume_ids = list(dict.fromkeys(data.resume_ids))
    material_ids = list(dict.fromkeys(data.material_ids))
    for resume_id in resume_ids:
        await service.require_owned(InterviewResume, user.id, resume_id)
    for material_id in material_ids:
        await service.require_owned(InterviewMaterial, user.id, material_id)
    current_resume_ids = set((await db.execute(select(InterviewResumeExperience.resume_id).where(InterviewResumeExperience.experience_id == item.id))).scalars().all())
    current_material_ids = set((await db.execute(select(InterviewMaterialExperience.material_id).where(InterviewMaterialExperience.experience_id == item.id))).scalars().all())
    if ((data.expected_resume_ids is not None and set(data.expected_resume_ids) != current_resume_ids)
            or (data.expected_material_ids is not None and set(data.expected_material_ids) != current_material_ids)):
        raise HTTPException(status_code=409, detail="关联已发生变化，请收起并重新打开后再修改。")
    await db.execute(delete(InterviewResumeExperience).where(InterviewResumeExperience.experience_id == item.id))
    await db.execute(delete(InterviewMaterialExperience).where(InterviewMaterialExperience.experience_id == item.id))
    for resume_id in resume_ids:
        db.add(InterviewResumeExperience(resume_id=resume_id, experience_id=item.id))
    for material_id in material_ids:
        db.add(InterviewMaterialExperience(material_id=material_id, experience_id=item.id))
    await db.flush()
    return {"resume_ids": [str(value) for value in resume_ids], "material_ids": [str(value) for value in material_ids]}


@router.delete("/experiences/{experience_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_experience(experience_id: UUID, user: CurrentUser, db: DBSession):
    item = await InterviewLibraryService(db).require_owned(InterviewExperience, user.id, experience_id)
    await db.execute(delete(InterviewResumeExperience).where(InterviewResumeExperience.experience_id == item.id))
    await db.execute(delete(InterviewMaterialExperience).where(InterviewMaterialExperience.experience_id == item.id))
    await db.delete(item)
    await db.flush()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


async def replace_experience_links(db, user_id, item_id, experience_ids, model, link_model, link_field):
    service = InterviewLibraryService(db)
    await service.require_owned(model, user_id, item_id)
    ids = list(dict.fromkeys(experience_ids))
    for experience_id in ids:
        await service.require_owned(InterviewExperience, user_id, experience_id)
    await db.execute(delete(link_model).where(getattr(link_model, link_field) == item_id))
    for experience_id in ids:
        db.add(link_model(**{link_field: item_id, "experience_id": experience_id}))
    await db.flush()
    return {"experience_ids": [str(value) for value in ids]}


@router.put("/resumes/{resume_id}/experiences")
async def set_resume_experiences(resume_id: UUID, data: ExperienceLinks, user: CurrentUser, db: DBSession):
    return await replace_experience_links(db, user.id, resume_id, data.experience_ids, InterviewResume, InterviewResumeExperience, "resume_id")


@router.put("/projects/{project_id}/resume")
async def set_project_resume(project_id: UUID, data: ProjectResumeLink, user: CurrentUser, db: DBSession):
    project = (await db.execute(select(InterviewProject).where(InterviewProject.id == project_id, InterviewProject.user_id == user.id).with_for_update())).scalar_one_or_none()
    if project is None:
        raise HTTPException(status_code=404, detail="面试项目不存在")
    new_resume = await InterviewLibraryService(db).require_owned(InterviewResume, user.id, data.resume_id) if data.resume_id else None
    previous = (await db.execute(select(InterviewResume).join(InterviewResumeProject, InterviewResumeProject.resume_id == InterviewResume.id).where(InterviewResumeProject.project_id == project_id, InterviewResume.user_id == user.id))).scalar_one_or_none()
    if previous and new_resume and previous.id == new_resume.id:
        return {"resume_id": str(new_resume.id)}
    await db.execute(delete(InterviewResumeProject).where(InterviewResumeProject.project_id == project_id))
    if previous and previous.project_id == project_id:
        previous.project_id = (await db.execute(select(InterviewResumeProject.project_id).where(InterviewResumeProject.resume_id == previous.id).order_by(InterviewResumeProject.project_id))).scalars().first()
    if new_resume:
        db.add(InterviewResumeProject(resume_id=new_resume.id, project_id=project_id))
        if new_resume.project_id is None:
            new_resume.project_id = project_id
    await db.flush()
    return {"resume_id": str(new_resume.id) if new_resume else None}


@router.put("/materials/{material_id}/experiences")
async def set_material_experiences(material_id: UUID, data: ExperienceLinks, user: CurrentUser, db: DBSession):
    return await replace_experience_links(db, user.id, material_id, data.experience_ids, InterviewMaterial, InterviewMaterialExperience, "material_id")


def material_result(item):
    return {"id": str(item.id), "title": item.title, "filename": item.filename,
            "resume_ids": item.resume_ids, "project_ids": item.project_ids, "source_type": item.source_type, "has_source": bool(item.source_ref),
            "created_at": item.created_at}


@router.get("/materials")
async def list_materials(user: CurrentUser, db: DBSession):
    result = await db.execute(select(InterviewMaterial).options(defer(InterviewMaterial.file_data), defer(InterviewMaterial.content)).where(InterviewMaterial.user_id == user.id).order_by(InterviewMaterial.created_at.desc()))
    return [material_result(item) for item in result.scalars().all()]


@router.post("/materials", status_code=status.HTTP_201_CREATED)
async def create_material(user: CurrentUser, db: DBSession, file: UploadFile = File(...)):
    filename = PurePath((file.filename or "").replace("\\", "/")).name
    if not filename or len(filename) > 255:
        raise HTTPException(status_code=422, detail="文件名无效")
    data = await file.read()
    content = await run_in_threadpool(extract_interview_document, data, filename)
    item = InterviewMaterial(user_id=user.id, title=PurePath(filename).stem[:255], filename=filename, content=content, file_data=data, resume_ids=[], project_ids=[])
    db.add(item)
    await db.flush()
    await db.refresh(item)
    return material_result(item)


@router.put("/materials/{material_id}/file")
async def replace_material_file(material_id: UUID, user: CurrentUser, db: DBSession, file: UploadFile = File(...)):
    item = await InterviewLibraryService(db).require_owned(InterviewMaterial, user.id, material_id)
    filename = PurePath((file.filename or "").replace("\\", "/")).name
    if not filename or len(filename) > 255:
        raise HTTPException(status_code=422, detail="文件名无效")
    data = await file.read()
    content = await run_in_threadpool(extract_interview_document, data, filename)
    item.filename, item.title = filename, PurePath(filename).stem[:255]
    item.content, item.file_data = content, data
    item.source_type, item.source_ref = None, None
    await db.flush()
    return material_result(item)


@router.post("/materials/{material_id}/refresh")
async def refresh_cloud_material(material_id: UUID, user: CurrentUser, db: DBSession):
    item = await InterviewLibraryService(db).require_owned(InterviewMaterial, user.id, material_id)
    if item.source_type == "feishu" and item.source_ref:
        from app.services.feishu_cli import read_document, require_owner
    elif item.source_type == "tencent" and item.source_ref:
        from app.services.tencent_docs import read_document, require_owner
    else:
        raise HTTPException(status_code=422, detail="未记录文档来源，请重新选择原文。")
    require_owner(user)
    content = await read_document(item.source_ref)
    item.content, item.file_data = content, content.encode("utf-8")
    await db.flush()
    return material_result(item)


@router.put("/materials/{material_id}")
async def update_material_links(material_id: UUID, data: MaterialLinks, user: CurrentUser, db: DBSession):
    service = InterviewLibraryService(db)
    item = await service.require_owned(InterviewMaterial, user.id, material_id)
    for value in set(data.resume_ids):
        await service.require_owned(InterviewResume, user.id, value)
    for value in set(data.project_ids):
        await service.require_owned(InterviewProject, user.id, value)
    item.resume_ids = list(dict.fromkeys(str(value) for value in data.resume_ids))
    item.project_ids = list(dict.fromkeys(str(value) for value in data.project_ids))
    await db.flush()
    return material_result(item)


@router.get("/materials/{material_id}/file")
async def get_material_file(material_id: UUID, user: CurrentUser, db: DBSession):
    item = await InterviewLibraryService(db).require_owned(InterviewMaterial, user.id, material_id)
    return {"filename": item.filename, "base64": base64.b64encode(item.file_data).decode("ascii"), "content": item.content}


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
    retired_xiaohongshu()


@router.post("/xiaohongshu/qrcode")
async def xiaohongshu_qrcode(user: CurrentUser, response: Response):
    retired_xiaohongshu()


@router.post("/xiaohongshu/refresh")
async def xiaohongshu_refresh(user: CurrentUser, response: Response):
    retired_xiaohongshu()


@router.get("/resumes", response_model=list[ResumeRead])
async def list_resumes(user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    return await InterviewLibraryService(db).list_resumes(user.id, skip, limit)


@router.post("/resumes", response_model=ResumeRead, status_code=status.HTTP_201_CREATED)
async def create_resume(user: CurrentUser, db: DBSession, file: UploadFile = File(...), title: str = Form(..., min_length=1, max_length=255), content: str | None = Form(None, min_length=1), project_id: UUID | None = Form(None)):
    data = await file.read()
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
    images = []
    for file in files:
        data = await file.read()
        if not data:
            raise BadRequestError(message="图片为空")
        try:
            with Image.open(io.BytesIO(data)) as image:
                formats = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp", "GIF": "image/gif"}
                content_type = formats.get(image.format)
                if content_type is None:
                    raise BadRequestError(message="图片格式不支持")
                image.verify()
        except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
            raise BadRequestError(message="无法读取图片，请检查文件") from exc
        filename = PurePath((file.filename or "JD图片").replace("\\", "/")).name[:255] or "JD图片"
        images.append({"filename": filename, "content_type": content_type, "file_data": data})
    return images


@router.post("/projects/with-images", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
async def create_project_with_images(user: CurrentUser, db: DBSession, company: str = Form(..., min_length=1, max_length=255), position: str = Form(..., min_length=1, max_length=255), job_description: str = Form(""), resume_id: UUID | None = Form(None), files: list[UploadFile] = File(default=[])):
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


@router.get("/projects/{project_id}/jd-images/{image_id}/raw")
async def get_jd_image_raw(project_id: UUID, image_id: UUID, request: Request, user: CurrentUser, db: DBSession):
    image = await InterviewLibraryService(db).get_project_image(user.id, project_id, image_id)
    etag = f'"{hashlib.sha256(image.file_data).hexdigest()}"'
    headers = {"ETag": etag, "Cache-Control": "private, no-cache", "Vary": "Authorization", "X-Content-Type-Options": "nosniff"}
    candidates = [value.strip().removeprefix("W/") for value in request.headers.get("if-none-match", "").split(",")]
    if etag in candidates or "*" in candidates:
        return Response(status_code=304, headers=headers)
    return Response(content=image.file_data, media_type=image.content_type, headers=headers)


@router.put("/projects/{project_id}/jd", response_model=ProjectRead)
async def update_project_jd(project_id: UUID, user: CurrentUser, db: DBSession, job_description: str = Form(""), files: list[UploadFile] = File(default=[])):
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
        from app.services.interview_retrieval import retrieve_evidence
        evidence = await retrieve_evidence(db, user.id, jd[:1000], project_id, pinned_resume_id=resume.id if resume else None)
        return await suggest_questions(model, jd, [fact.content for fact in facts], resume.content if resume else None, evidence)
    except Exception as exc:
        raise HTTPException(status_code=502, detail="问题生成暂时不可用，请稍后重试。") from exc


@router.post("/projects/{project_id}/search-questions", response_model=SearchResults)
async def search_questions(project_id: UUID, user: CurrentUser):
    raise HTTPException(status_code=410, detail="请使用“检索面经”查看全网搜索结果。")


@router.post("/projects/{project_id}/xiaohongshu-search", response_model=SearchResults)
async def search_xiaohongshu(project_id: UUID, data: XiaohongshuSearchRequest, user: CurrentUser):
    retired_xiaohongshu()


@router.post("/projects/{project_id}/search-clues")
async def search_clues(project_id: UUID, data: ClueSearchRequest, user: CurrentUser, db: DBSession):
    project = await InterviewLibraryService(db).get_project(user.id, project_id)
    sources = await search_interview_sources(project.company, project.position, limit=data.limit)
    return {"sources": sources}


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
async def list_library_answers(user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=500)):
    """Read the owner's answer versions for the continuous question-library view."""
    from app.repositories import interview_library as repo
    return await repo.list_owned(db, InterviewAnswerVersion, user.id, skip=skip, limit=limit)


@router.post("/questions", response_model=QuestionRead, status_code=status.HTTP_201_CREATED)
async def create_question(data: QuestionCreate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).create_question(user.id, data)


@router.get("/questions", response_model=list[QuestionRead])
async def list_questions(user: CurrentUser, db: DBSession, category: str | None = Query(default=None, max_length=100), skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=500)):
    return await InterviewLibraryService(db).list_questions(user.id, category, skip, limit)


@router.post("/questions/import", response_model=list[QuestionRead], status_code=status.HTTP_201_CREATED)
async def import_questions(data: QuestionImport, user: CurrentUser, db: DBSession):
    from app.schemas.interview_library import QuestionCreate, AnswerVersionCreate
    service = InterviewLibraryService(db)
    created = []
    for entry in data.questions:
        question = await service.create_question(user.id, QuestionCreate(content=entry.content, category="通用" if data.source == "用户添加" else "导入", tags=entry.tags, source=data.source))
        if entry.answer.strip():
            await service.create_answer(user.id, question.id, AnswerVersionCreate(title="基础版", content=entry.answer))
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
            title = answer_version_title(answer.title, answer.project_id).replace(chr(10), " ")
            heading = title if title == context else f"{title}（{context}）"
            lines.extend([f"### {heading}", "", answer.content, ""])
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


@router.patch("/questions/{question_id}/answers/{answer_id}", response_model=AnswerVersionRead)
async def update_answer(question_id: UUID, answer_id: UUID, data: AnswerVersionUpdate, user: CurrentUser, db: DBSession):
    return await InterviewLibraryService(db).update_answer(user.id, question_id, answer_id, data)


@router.delete("/questions/{question_id}/answers/{answer_id}")
async def delete_answer(question_id: UUID, answer_id: UUID, user: CurrentUser, db: DBSession):
    await InterviewLibraryService(db).delete_answer(user.id, question_id, answer_id)
    return {"deleted": True}
