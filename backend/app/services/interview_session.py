"""Workflow for saved transcripts, confirmation and interview reviews."""

from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.interview_session import extract_transcript, review_session
from app.core.exceptions import BadRequestError, NotFoundError
from app.db.models.interview import InterviewProject, InterviewQuestion, InterviewSession, InterviewSessionHistory
from app.repositories import interview_library as repo
from app.repositories.interview_session import InterviewChangedError, update_if_current
from app.schemas.interview_library import AnswerVersionCreate
from app.schemas.interview_session import ConfirmedPairToLibrary, ConfirmPairs, PairQuestionLinkUpdate, SessionCreate
from app.services.interview_library import InterviewLibraryService
from app.services.interview_question_match import preserve_question_links, suggest_question_links


class InterviewSessionService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.library = InterviewLibraryService(db)

    async def create(self, user_id: UUID, data: SessionCreate):
        project = (await self.db.execute(select(InterviewProject).where(InterviewProject.id == data.project_id, InterviewProject.user_id == user_id).with_for_update())).scalar_one_or_none()
        if project is None:
            raise NotFoundError(message="面试项目不存在")
        record = dict(project.interview_record or {})
        rounds = [dict(item) for item in record.get("rounds", [])]
        selected = next((item for item in rounds if item.get("id") == str(data.round_id)), None) if data.round_id else None
        if data.round_id and not selected:
            raise BadRequestError(message="面试轮次不存在，请刷新后重试。")
        if selected and selected.get("session_id"):
            raise BadRequestError(message="该轮面试已有复盘，请打开已有复盘。")
        session = await repo.create(self.db, InterviewSession, user_id, data.model_dump(exclude={"round_id"}))
        if selected is not None:
            selected["session_id"] = str(session.id)
            record["rounds"] = rounds
            project.interview_record = record
            project.record_revision += 1
            await self.db.flush()
        return session

    async def get(self, user_id: UUID, session_id: UUID):
        return await self.library.require_owned(InterviewSession, user_id, session_id)

    async def list(self, user_id: UUID, project_id: UUID, skip: int, limit: int):
        await self.library.require_owned(InterviewProject, user_id, project_id)
        return await repo.list_owned(self.db, InterviewSession, user_id, project_id=project_id, skip=skip, limit=limit)

    async def extract(self, user_id: UUID, session_id: UUID, model: Any):
        item = await self.get(user_id, session_id)
        from app.services.interview_retrieval import retrieve_evidence
        evidence = await retrieve_evidence(self.db, user_id, item.raw_transcript[:1000], item.project_id)
        draft = await extract_transcript(model, item.raw_transcript, evidence)
        # A new draft never overwrites confirmed answers or their review.
        return await update_if_current(self.db, item, draft_pairs=[p.model_dump() for p in draft.pairs], draft_pending=True)

    async def confirm(self, user_id: UUID, session_id: UUID, data: ConfirmPairs):
        item = await self.get(user_id, session_id)
        if item.revision != data.expected_revision:
            raise InterviewChangedError()
        previous = {"session_id": item.id, "revision": item.revision, "confirmed_pairs": item.confirmed_pairs, "review_result": item.review_result}
        pairs = [pair.model_dump() for pair in data.pairs]
        links = preserve_question_links(item.confirmed_pairs or [], pairs, item.question_links or {})
        updated = await update_if_current(
            self.db, item, confirmed_pairs=pairs, question_links=links,
            draft_pending=False, review_result=None,
        )
        if previous["confirmed_pairs"] is not None or previous["review_result"] is not None:
            await repo.create(self.db, InterviewSessionHistory, user_id, previous)
        return updated

    async def review(self, user_id: UUID, session_id: UUID, model: Any):
        item = await self.get(user_id, session_id)
        if not item.confirmed_pairs:
            raise BadRequestError(message="请先确认面试问答")
        jd = await self.library.get_effective_jd(user_id, item.project_id)
        from app.services.interview_retrieval import retrieve_evidence
        query = " ".join(str(pair.get("question", "")) for pair in item.confirmed_pairs)[:1000] or jd[:1000]
        evidence = await retrieve_evidence(self.db, user_id, query, item.project_id)
        result = await review_session(model, jd, item.confirmed_pairs, evidence)
        previous = {"session_id": item.id, "revision": item.revision, "confirmed_pairs": item.confirmed_pairs, "review_result": item.review_result}
        updated = await update_if_current(self.db, item, review_result=result.model_dump())
        if previous["review_result"] is not None:
            await repo.create(self.db, InterviewSessionHistory, user_id, previous)
        return updated

    async def link_conversation(self, user_id: UUID, session_id: UUID, conversation_id: UUID):
        from app.db.models.conversation import Conversation
        item = await self.get(user_id, session_id)
        await self.library.require_owned(Conversation, user_id, conversation_id)
        project = (await self.db.execute(select(InterviewProject).where(InterviewProject.id == item.project_id, InterviewProject.user_id == user_id).with_for_update())).scalar_one_or_none()
        if project is None:
            raise NotFoundError(message="面试项目不存在")
        record = dict(project.interview_record or {})
        rounds = [dict(entry) for entry in record.get("rounds", [])]
        round_item = next((entry for entry in rounds if entry.get("session_id") == str(session_id)), None)
        if round_item is None:
            raise BadRequestError(message="该复盘尚未关联面试轮次")
        round_item["conversation_id"] = str(conversation_id)
        record["rounds"] = rounds
        project.interview_record = record
        project.record_revision += 1
        await self.db.flush()
        return {"conversation_id": str(conversation_id)}

    async def history(self, user_id: UUID, session_id: UUID, skip: int, limit: int):
        await self.get(user_id, session_id)
        return await repo.list_owned(self.db, InterviewSessionHistory, user_id, session_id=session_id, skip=skip, limit=limit)

    async def question_matches(self, user_id: UUID, session_id: UUID):
        item = await self.get(user_id, session_id)
        if not item.confirmed_pairs or item.draft_pending:
            return {"revision": item.revision, "matches": []}

        rows = await self.db.execute(
            select(InterviewQuestion.id, InterviewQuestion.content).where(InterviewQuestion.user_id == user_id)
        )
        questions = [question for question in rows if question.content.strip()]
        by_id = {str(question.id): question for question in questions}
        links = item.question_links or {}
        linked = {}
        pending = {}
        for index, pair in enumerate(item.confirmed_pairs):
            existing = by_id.get(links.get(str(index)))
            if existing:
                linked[index] = existing
            else:
                pending[index] = pair["question"]
        suggestions = await suggest_question_links(self.db, user_id, pending, questions)
        return {
            "revision": item.revision,
            "matches": [
                {"pair_index": index, "question_id": question.id, "question": question.content, "linked": index in linked}
                for index, question in sorted({**linked, **suggestions}.items())
            ],
        }

    async def update_question_link(self, user_id: UUID, session_id: UUID, data: PairQuestionLinkUpdate):
        item = await self.get(user_id, session_id)
        if item.revision != data.expected_revision:
            raise InterviewChangedError()
        if item.draft_pending or not item.confirmed_pairs or data.pair_index >= len(item.confirmed_pairs):
            raise BadRequestError(message="请选择已确认的问答")
        if not item.confirmed_pairs[data.pair_index]["question"].strip():
            raise BadRequestError(message="请先填写面试问题")
        links = dict(item.question_links or {})
        key = str(data.pair_index)
        if data.question_id:
            question = await self.library.get_question(user_id, data.question_id)
            links[key] = str(question.id)
        else:
            links.pop(key, None)
        return await update_if_current(self.db, item, question_links=links)

    async def save_pair(self, user_id: UUID, session_id: UUID, data: ConfirmedPairToLibrary):
        item = await self.get(user_id, session_id)
        if item.revision != data.expected_revision:
            raise InterviewChangedError()
        if not item.confirmed_pairs or data.pair_index >= len(item.confirmed_pairs):
            raise BadRequestError(message="请选择已确认的问答")
        pair = item.confirmed_pairs[data.pair_index]
        if not pair["question"].strip() or not pair["answer"].strip():
            raise BadRequestError(message="保存前请补充问题和回答")
        # Atomic revision claim prevents saving a stale interpretation concurrently.
        await update_if_current(self.db, item)
        if data.question_id:
            question = await self.library.get_question(user_id, data.question_id)
        else:
            question = await repo.create(self.db, InterviewQuestion, user_id, {
                "content": pair["question"], "category": data.category, "source": "面试复盘", "source_url": None,
            })
        answer = await self.library.create_answer(user_id, question.id, AnswerVersionCreate(
            title=data.title, content=pair["answer"], project_id=item.project_id,
        ))
        await repo.update(self.db, answer, {"source_session_id": item.id, "source_pair_index": data.pair_index, "source_pair_snapshot": pair})
        item.question_links = {**(item.question_links or {}), str(data.pair_index): str(question.id)}
        await self.db.flush()
        return {"question_id": question.id, "answer_id": answer.id}
