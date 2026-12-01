"""面试复盘相关接口。"""
import os

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from langchain_openai import ChatOpenAI
from pydantic import BaseModel

from app.agents.interview_review import run_interview_review
from app.api.deps import CurrentUser, DBSession

from app.schemas.interview_review import (
    InterviewReviewCreate,
    InterviewReviewResponse,
)

router = APIRouter()


class ReviewInputCheckResponse(BaseModel):
    """材料校验结果。"""

    message: str
    received_fields: list[str]


def get_review_model() -> Any:
    """创建面试复盘使用的 DeepSeek 模型。"""
    api_key = os.getenv("DEEPSEEK_API_KEY", "").strip()

    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="复盘模型尚未配置，请先配置 DeepSeek API Key。",
        )

    return ChatOpenAI(
        model="deepseek-flash",
        api_key=api_key,
        base_url="https://api.deepseek.com",
        temperature=0.3,
        max_tokens=2048,
        timeout=60,
        max_retries=0,
        extra_body={"thinking": {"type": "disabled"}},
    )


@router.post("/validate", response_model=ReviewInputCheckResponse)
async def validate_review_input(
    review: InterviewReviewCreate,
    current_user: CurrentUser,
) -> ReviewInputCheckResponse:
    """检查登录用户提交的复盘材料是否符合基本要求。"""
    return ReviewInputCheckResponse(
        message="复盘材料校验通过",
        received_fields=list(review.model_fields_set),
    )


@router.post("/analyze", response_model=InterviewReviewResponse)
async def analyze_interview_answer(
    review: InterviewReviewCreate,
    current_user: CurrentUser,
    db: DBSession,
    model: Annotated[Any, Depends(get_review_model)],
) -> InterviewReviewResponse:
    """结合岗位和个人经历分析一条面试回答。"""
    try:
        from app.services.interview_retrieval import retrieve_evidence
        evidence = await retrieve_evidence(db, current_user.id, review.interview_question, None)
        return await run_interview_review(review, model, evidence)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="面试复盘暂时不可用，请检查模型配置或稍后重试。",
        ) from exc

from app.agents.interview_revision import run_interview_revision
from app.schemas.interview_review import (
    InterviewAnswerRevisionCreate,
    InterviewAnswerRevisionResponse,
)


@router.post("/revise", response_model=InterviewAnswerRevisionResponse)
async def revise_interview_answer(
    revision: InterviewAnswerRevisionCreate,
    current_user: CurrentUser,
    db: DBSession,
    model: Annotated[Any, Depends(get_review_model)],
) -> InterviewAnswerRevisionResponse:
    """根据用户补充的事实与想法，生成回答修改稿。"""
    try:
        from app.services.interview_retrieval import retrieve_evidence
        evidence = await retrieve_evidence(db, current_user.id, revision.interview_question, None)
        return await run_interview_revision(revision, model, evidence)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="回答改写暂时不可用，请检查模型配置或稍后重试。",
        ) from exc