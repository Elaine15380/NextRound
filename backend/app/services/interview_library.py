"""Owner-checked personal interview library operations."""

from uuid import UUID

from sqlalchemy import select, update, delete
from sqlalchemy.orm import defer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError, BadRequestError, AppException
from app.services.interview_document import extract_interview_document, MAX_TEXT_CHARS
from starlette.concurrency import run_in_threadpool
from app.db.models.interview import InterviewAnswerVersion, InterviewFact, InterviewProject, InterviewProjectImage, InterviewQuestion, InterviewTagOrder, InterviewResume, InterviewResumeProject, InterviewSession
from app.repositories import interview_library as repo
from app.repositories.interview_session import InterviewChangedError
from app.schemas.interview_library import ResumeRead, AnswerVersionCreate, AnswerVersionUpdate, FactCreate, ProjectCreate, ProjectUpdate, QuestionCreate, QuestionUpdate


class InterviewLibraryService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def _resume_result(self, item):
        ids = (await self.db.execute(select(InterviewResumeProject.project_id).where(InterviewResumeProject.resume_id == item.id).order_by(InterviewResumeProject.project_id))).scalars().all()
        result = ResumeRead.model_validate(item).model_dump()
        result["project_ids"] = list(ids)
        return result

    async def list_resumes(self, user_id: UUID, skip: int = 0, limit: int = 50):
        query = (select(InterviewResume).options(defer(InterviewResume.file_data))
                 .where(InterviewResume.user_id == user_id)
                 .order_by(InterviewResume.created_at.desc(), InterviewResume.id.desc())
                 .offset(skip).limit(limit))
        items = (await self.db.execute(query)).scalars().all()
        return [await self._resume_result(item) for item in items]

    async def _set_resume_projects(self, user_id, item, project_ids):
        project_ids = list(dict.fromkeys(project_ids))
        for project_id in sorted(project_ids, key=str):
            project = (await self.db.execute(select(InterviewProject).where(InterviewProject.id == project_id, InterviewProject.user_id == user_id).with_for_update())).scalar_one_or_none()
            if project is None:
                raise NotFoundError(message="面试项目不存在")
        if project_ids:
            conflicts = (await self.db.execute(select(InterviewResumeProject.project_id).where(InterviewResumeProject.project_id.in_(project_ids), InterviewResumeProject.resume_id != item.id))).scalars().all()
            if conflicts:
                raise BadRequestError(message="所选岗位已关联其他简历，请刷新后重试。")
        await self.db.execute(delete(InterviewResumeProject).where(InterviewResumeProject.resume_id == item.id))
        for project_id in project_ids:
            self.db.add(InterviewResumeProject(resume_id=item.id, project_id=project_id))
        item.project_id = project_ids[0] if project_ids else None
        await self.db.flush()

    async def create_resume(self, user_id: UUID, values: dict):
        project_id = values.pop("project_id")
        item = await repo.create(self.db, InterviewResume, user_id, {**values, "project_id": None})
        await self._set_resume_projects(user_id, item, [project_id] if project_id else [])
        return await self._resume_result(item)

    async def update_resume(self, user_id: UUID, item_id: UUID, data):
        item = (await self.db.execute(select(InterviewResume).where(InterviewResume.id == item_id, InterviewResume.user_id == user_id).with_for_update())).scalar_one_or_none()
        if item is None:
            raise NotFoundError(message="记录不存在")
        ids = data.project_ids if data.project_ids is not None else ([data.project_id] if data.project_id else [])
        await self._set_resume_projects(user_id, item, ids)
        item.title = data.title
        item.content = data.content
        await self.db.flush()
        return await self._resume_result(item)

    async def create_fact(self, user_id: UUID, data: FactCreate):
        return await repo.create(self.db, InterviewFact, user_id, data.model_dump())

    async def list_facts(self, user_id: UUID, skip: int = 0, limit: int = 50):
        return await repo.list_owned(self.db, InterviewFact, user_id, skip=skip, limit=limit)

    async def update_fact(self, user_id: UUID, item_id: UUID, data: FactCreate):
        item = await self.require_owned(InterviewFact, user_id, item_id)
        return await repo.update(self.db, item, data.model_dump())

    async def list_project_images(self, user_id: UUID, project_id: UUID):
        await self.get_project(user_id, project_id)
        query = (select(InterviewProjectImage).options(defer(InterviewProjectImage.file_data))
                 .where(InterviewProjectImage.user_id == user_id, InterviewProjectImage.project_id == project_id)
                 .order_by(InterviewProjectImage.created_at, InterviewProjectImage.id))
        return list((await self.db.execute(query)).scalars().all())

    async def add_project_images(self, user_id: UUID, project_id: UUID, images: list[dict]):
        if len(await self.list_project_images(user_id, project_id)) + len(images) > 10:
            raise BadRequestError(message="每个岗位最多保存 10 张 JD 图片")
        failed = False
        extensions = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif"}
        for image in images:
            try:
                extracted = await run_in_threadpool(extract_interview_document, image["file_data"], "jd" + extensions[image["content_type"]])
            except AppException:
                extracted = None
                failed = True
            await repo.create(self.db, InterviewProjectImage, user_id, {**image, "project_id": project_id, "extracted_text": extracted})
        return failed

    async def get_effective_jd(self, user_id: UUID, project_id: UUID, *, allow_empty: bool = False):
        project = await self.get_project(user_id, project_id)
        parts = [project.job_description.strip()] if project.job_description.strip() else []
        images = await self.list_project_images(user_id, project_id)
        extensions = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif"}
        for image in images:
            if image.extracted_text is None:
                original = await self.get_project_image(user_id, project_id, image.id)
                original.extracted_text = await run_in_threadpool(extract_interview_document, original.file_data, "jd" + extensions[original.content_type])
                await self.db.flush()
            parts.append(image.extracted_text)
        text = "\n\n".join(parts)
        if len(text) > MAX_TEXT_CHARS:
            raise BadRequestError(message="JD 文字和图片识别结果超过 20000 字，请精简后重试。")
        if not text.strip() and not allow_empty:
            raise BadRequestError(message="请先添加岗位描述或 JD 图片。")
        return text

    async def get_project_image(self, user_id: UUID, project_id: UUID, image_id: UUID):
        await self.get_project(user_id, project_id)
        image = await self.require_owned(InterviewProjectImage, user_id, image_id)
        if image.project_id != project_id:
            raise NotFoundError(message="图片不存在")
        return image

    async def create_project(self, user_id: UUID, data: ProjectCreate):
        resume = None
        if data.resume_id:
            resume = (await self.db.execute(select(InterviewResume).where(InterviewResume.id == data.resume_id, InterviewResume.user_id == user_id).with_for_update())).scalar_one_or_none()
            if resume is None:
                raise NotFoundError(message="简历不存在")
        project = await repo.create(self.db, InterviewProject, user_id, data.model_dump(exclude={"resume_id"}))
        if resume:
            self.db.add(InterviewResumeProject(resume_id=resume.id, project_id=project.id))
            if resume.project_id is None:
                resume.project_id = project.id
            await self.db.flush()
        return project

    async def get_project_resume(self, user_id: UUID, project_id: UUID):
        query = (select(InterviewResume).join(InterviewResumeProject, InterviewResumeProject.resume_id == InterviewResume.id)
                 .where(InterviewResumeProject.project_id == project_id, InterviewResume.user_id == user_id))
        return (await self.db.execute(query)).scalar_one_or_none()

    async def list_projects(self, user_id: UUID, skip: int = 0, limit: int = 50):
        return await repo.list_owned(self.db, InterviewProject, user_id, skip=skip, limit=limit)

    async def get_project(self, user_id: UUID, item_id: UUID):
        return await self.require_owned(InterviewProject, user_id, item_id)

    async def list_project_answers(self, user_id: UUID, project_id: UUID, skip: int = 0, limit: int = 50):
        await self.get_project(user_id, project_id)
        return await repo.list_owned(self.db, InterviewAnswerVersion, user_id, project_id=project_id, skip=skip, limit=limit)

    async def get_interview_record(self, user_id: UUID, project_id: UUID):
        project = await self.get_project(user_id, project_id)
        return {**project.interview_record, "revision": project.record_revision}

    async def update_interview_record(self, user_id: UUID, project_id: UUID, data):
        project = await self.get_project(user_id, project_id)
        for item in data.rounds:
            if item.session_id:
                session = await self.require_owned(InterviewSession, user_id, item.session_id)
                if session.project_id != project_id:
                    raise NotFoundError(message="面试复盘记录不存在")
        record = data.model_dump(mode="json", exclude={"expected_revision"})
        stmt = (update(InterviewProject).where(
            InterviewProject.id == project_id,
            InterviewProject.user_id == user_id,
            InterviewProject.record_revision == data.expected_revision,
        ).values(interview_record=record, record_revision=data.expected_revision + 1)
            .execution_options(synchronize_session=False))
        result = await self.db.execute(stmt)
        if result.rowcount != 1:
            raise InterviewChangedError(message="面试记录已在其他页面更改，请复制当前内容后刷新。")
        await self.db.flush()
        await self.db.refresh(project)
        return {**record, "revision": data.expected_revision + 1}

    async def update_project(self, user_id: UUID, item_id: UUID, data: ProjectUpdate):
        item = await self.get_project(user_id, item_id)
        return await repo.update(self.db, item, data.model_dump(exclude_unset=True))

    async def create_question(self, user_id: UUID, data: QuestionCreate):
        return await repo.create(self.db, InterviewQuestion, user_id, data.model_dump())

    async def get_question(self, user_id: UUID, item_id: UUID):
        return await self.require_owned(InterviewQuestion, user_id, item_id)

    async def update_question(self, user_id: UUID, item_id: UUID, data: QuestionUpdate):
        item = await self.get_question(user_id, item_id)
        return await repo.update(self.db, item, data.model_dump(exclude_unset=True))

    async def list_questions(self, user_id: UUID, category: str | None = None, skip: int = 0, limit: int = 50):
        query = select(InterviewQuestion).where(InterviewQuestion.user_id == user_id)
        if category is not None:
            query = query.where(InterviewQuestion.category == category)
        result = await self.db.execute(query.order_by(InterviewQuestion.sort_order.asc().nulls_first(), InterviewQuestion.created_at.desc(), InterviewQuestion.id.desc()).offset(skip).limit(limit))
        return list(result.scalars().all())

    async def reorder_questions(self, user_id: UUID, question_id: UUID, target_id: UUID, position: str):
        questions = list((await self.db.execute(select(InterviewQuestion).where(InterviewQuestion.user_id == user_id).order_by(InterviewQuestion.sort_order.asc().nulls_first(), InterviewQuestion.created_at.desc(), InterviewQuestion.id.desc()).with_for_update())).scalars().all())
        dragged = next((item for item in questions if item.id == question_id), None)
        target = next((item for item in questions if item.id == target_id), None)
        if dragged is None or target is None:
            raise NotFoundError(message="问题不存在，请刷新后重试。")
        if question_id != target_id:
            questions.remove(dragged)
            index = questions.index(target) + (1 if position == "after" else 0)
            questions.insert(index, dragged)
            for index, item in enumerate(questions):
                item.sort_order = index
            await self.db.flush()
        return {"updated": True}

    async def get_tag_order(self, user_id: UUID):
        item = (await self.db.execute(select(InterviewTagOrder).where(InterviewTagOrder.user_id == user_id))).scalar_one_or_none()
        return {"paths": item.paths if item else []}

    async def reorder_tags(self, user_id: UUID, parent: str, paths: list[str]):
        questions = (await self.db.execute(select(InterviewQuestion).where(InterviewQuestion.user_id == user_id).order_by(InterviewQuestion.id).with_for_update())).scalars().all()
        known = set()
        for question in questions:
            for tag in question.tags or []:
                parts = tag.split("/")
                known.update(path for i in range(1, len(parts) + 1) if (path := "/".join(parts[:i])))
        siblings = {path for path in known if path.rpartition("/")[0] == parent}
        if len(paths) != len(set(paths)) or set(paths) != siblings:
            raise BadRequestError(message="标签列表已变化，请刷新后重试。")
        item = (await self.db.execute(select(InterviewTagOrder).where(InterviewTagOrder.user_id == user_id).with_for_update())).scalar_one_or_none()
        if item is None:
            item = InterviewTagOrder(user_id=user_id, paths=[])
            self.db.add(item)
        item.paths = [path for path in item.paths if path.rpartition("/")[0] != parent] + paths
        await self.db.flush()
        return {"paths": item.paths}

    async def rename_question_tag(self, user_id: UUID, old_path: str, new_name: str):
        old_path = old_path.strip()
        new_name = new_name.strip()
        if not old_path or any(not part.strip() for part in old_path.split("/")):
            raise BadRequestError(message="原标签无效。")
        if not new_name or "/" in new_name or "\n" in new_name or "\r" in new_name or new_name.startswith("#"):
            raise BadRequestError(message="标签名称不能为空，且不能包含斜杠、换行或以 # 开头。")
        parent = old_path.rpartition("/")[0]
        new_path = f"{parent}/{new_name}" if parent else new_name
        questions = (await self.db.execute(select(InterviewQuestion).where(InterviewQuestion.user_id == user_id).order_by(InterviewQuestion.id).with_for_update())).scalars().all()
        updates = []
        for question in questions:
            tags = question.tags or []
            if not any(tag == old_path or tag.startswith(old_path + "/") for tag in tags):
                continue
            renamed = [new_path + tag[len(old_path):] if tag == old_path or tag.startswith(old_path + "/") else tag for tag in tags]
            if any(len(tag) > 50 for tag in renamed):
                raise BadRequestError(message="重命名后有标签超过 50 个字符，请使用更短的名称。")
            updates.append((question, list(dict.fromkeys(renamed))))
        if not updates:
            raise NotFoundError(message="标签不存在，请刷新后重试。")
        for question, tags in updates:
            question.tags = tags
        order = (await self.db.execute(select(InterviewTagOrder).where(InterviewTagOrder.user_id == user_id).with_for_update())).scalar_one_or_none()
        if order:
            order.paths = list(dict.fromkeys(new_path + path[len(old_path):] if path == old_path or path.startswith(old_path + "/") else path for path in order.paths))
        await self.db.flush()
        return {"updated_questions": len(updates), "new_path": new_path}

    async def require_owned(self, model: type, user_id: UUID, item_id: UUID):
        item = await repo.get_owned(self.db, model, user_id, item_id)
        if item is None:
            raise NotFoundError(message="记录不存在")
        return item

    async def create_answer(self, user_id: UUID, question_id: UUID, data: AnswerVersionCreate):
        await self.require_owned(InterviewQuestion, user_id, question_id)
        if data.project_id is not None:
            await self.require_owned(InterviewProject, user_id, data.project_id)
        return await repo.create(self.db, InterviewAnswerVersion, user_id, {
            **data.model_dump(), "question_id": question_id,
        })

    async def list_answers(self, user_id: UUID, question_id: UUID, skip: int = 0, limit: int = 50):
        await self.require_owned(InterviewQuestion, user_id, question_id)
        return await repo.list_owned(self.db, InterviewAnswerVersion, user_id, skip=skip, limit=limit, question_id=question_id)

    async def get_answer(self, user_id: UUID, question_id: UUID, answer_id: UUID):
        await self.get_question(user_id, question_id)
        answer = await self.require_owned(InterviewAnswerVersion, user_id, answer_id)
        if answer.question_id != question_id:
            raise NotFoundError(message="记录不存在")
        return answer

    async def update_answer(self, user_id: UUID, question_id: UUID, answer_id: UUID, data: AnswerVersionUpdate):
        answer = await self.get_answer(user_id, question_id, answer_id)
        if data.project_id is not None:
            await self.require_owned(InterviewProject, user_id, data.project_id)
        return await repo.update(self.db, answer, data.model_dump())

    async def delete_answer(self, user_id: UUID, question_id: UUID, answer_id: UUID):
        answer = await self.get_answer(user_id, question_id, answer_id)
        await self.db.delete(answer)
        await self.db.flush()
