"""Authenticated whole-interview transcript review."""

import logging
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel

from app.api.deps import CurrentUser, DBSession
from app.api.routes.v1.interview_review import get_review_model
from app.core.exceptions import AppException
from app.schemas.interview_session import ConfirmedPairToLibrary, ConfirmPairs, PairQuestionLinkUpdate, PairQuestionMatches, SessionCreate, SessionRead, SessionHistoryRead
from app.services.interview_session import InterviewSessionService
from app.services.interview_document import MAX_DOCUMENT_BYTES, extract_interview_document

router = APIRouter(prefix="/interview-sessions", tags=["interview-sessions"])
logger = logging.getLogger(__name__)


def _extraction_failure(exc: Exception) -> str:
    """Classify errors without logging model input, output, or credentials."""
    categories = {
        "AuthenticationError": "模型认证失败，请检查 DeepSeek 配置。",
        "PermissionDeniedError": "模型服务拒绝了请求，请检查 DeepSeek 账户权限。",
        "RateLimitError": "模型服务暂时限流或账户额度不足，请检查 DeepSeek 账户后重试。",
        "APIConnectionError": "无法连接模型服务，请检查网络后重试。",
        "APITimeoutError": "模型整理问答超时，请稍后重试。",
        "LengthFinishReasonError": "整理结果超出模型输出长度限制，无法生成完整问答。",
        "ValidationError": "模型返回的问答格式不完整，请重新整理。",
        "OutputParserException": "模型返回的问答格式不完整，请重新整理。",
        "BadRequestError": "模型服务未接受问答整理请求，请检查模型配置或稍后重试。",
        "NotFoundError": "找不到配置的模型，请检查 DeepSeek 模型名称。",
        "InternalServerError": "模型服务暂时发生错误，请稍后重试。",
        "APIStatusError": "模型服务返回了错误，请稍后重试。",
    }
    diagnostic_types = set(categories) | {"ValueError", "TypeError", "AttributeError", "KeyError", "IndexError", "RuntimeError", "TimeoutError", "JSONDecodeError"}
    actual_type = type(exc).__name__ if type(exc).__name__ in diagnostic_types else "unclassified"
    status_code = getattr(exc, "status_code", None)
    if not isinstance(status_code, int) or not 100 <= status_code <= 599:
        status_code = None
    name = next((cls.__name__ for cls in type(exc).__mro__ if cls.__name__ in categories), "other")
    logger.warning("Interview question extraction failed: %s type=%s status=%s", name, actual_type, status_code)
    return categories.get(name, "整理问答暂时失败，已保存的面试文字仍在，请稍后重试。")


class LibraryResult(BaseModel):
    question_id: UUID
    answer_id: UUID


class ReviewConversation(BaseModel):
    conversation_id: UUID


class ParsedDocument(BaseModel):
    text: str
    message: str


@router.post("/parse-document", response_model=ParsedDocument)
async def parse_document(user: CurrentUser, file: UploadFile = File(...)):
    data = await file.read(MAX_DOCUMENT_BYTES + 1)
    content = await run_in_threadpool(extract_interview_document, data, file.filename or "")
    return ParsedDocument(text=content, message="请检查并修正提取结果后再用于准备或复盘；OCR 与复杂排版可能出现遗漏或错误。")


@router.post("", response_model=SessionRead, status_code=status.HTTP_201_CREATED)
async def create_session(data: SessionCreate, user: CurrentUser, db: DBSession):
    return await InterviewSessionService(db).create(user.id, data)


@router.get("", response_model=list[SessionRead])
async def list_sessions(project_id: UUID, user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    return await InterviewSessionService(db).list(user.id, project_id, skip, limit)


@router.get("/{session_id}", response_model=SessionRead)
async def get_session(session_id: UUID, user: CurrentUser, db: DBSession):
    return await InterviewSessionService(db).get(user.id, session_id)


@router.get("/{session_id}/history", response_model=list[SessionHistoryRead])
async def session_history(session_id: UUID, user: CurrentUser, db: DBSession, skip: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
    return await InterviewSessionService(db).history(user.id, session_id, skip, limit)


@router.put("/{session_id}/conversation")
async def link_conversation(session_id: UUID, data: ReviewConversation, user: CurrentUser, db: DBSession):
    return await InterviewSessionService(db).link_conversation(user.id, session_id, data.conversation_id)


@router.post("/{session_id}/extract", response_model=SessionRead)
async def extract_session(session_id: UUID, user: CurrentUser, db: DBSession, model: Annotated[Any, Depends(get_review_model)]):
    try:
        return await InterviewSessionService(db).extract(user.id, session_id, model)
    except AppException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=_extraction_failure(exc)) from exc


@router.put("/{session_id}/confirmed-pairs", response_model=SessionRead)
async def confirm_session(session_id: UUID, data: ConfirmPairs, user: CurrentUser, db: DBSession):
    return await InterviewSessionService(db).confirm(user.id, session_id, data)


@router.post("/{session_id}/review", response_model=SessionRead)
async def review_full_session(session_id: UUID, user: CurrentUser, db: DBSession, model: Annotated[Any, Depends(get_review_model)]):
    try:
        return await InterviewSessionService(db).review(user.id, session_id, model)
    except AppException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail="整场复盘暂时不可用，请稍后重试。") from exc


@router.post("/{session_id}/save-pair", response_model=LibraryResult, status_code=201)
async def save_pair(session_id: UUID, data: ConfirmedPairToLibrary, user: CurrentUser, db: DBSession):
    return await InterviewSessionService(db).save_pair(user.id, session_id, data)


@router.get("/{session_id}/question-links", response_model=PairQuestionMatches)
async def question_matches(session_id: UUID, user: CurrentUser, db: DBSession):
    return await InterviewSessionService(db).question_matches(user.id, session_id)


@router.put("/{session_id}/question-links", response_model=SessionRead)
async def update_question_link(session_id: UUID, data: PairQuestionLinkUpdate, user: CurrentUser, db: DBSession):
    return await InterviewSessionService(db).update_question_link(user.id, session_id, data)
