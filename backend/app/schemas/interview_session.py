"""Schemas for whole-interview review and explicit user confirmation."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class InputModel(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class SessionCreate(InputModel):
    model_config = ConfigDict(str_strip_whitespace=False, extra="forbid")
    project_id: UUID
    round_id: UUID | None = None
    title: str = Field(min_length=1, max_length=255)
    raw_transcript: str = Field(min_length=1, max_length=20000)

    @field_validator("raw_transcript")
    @classmethod
    def require_nonblank_transcript(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("转写文本不能为空")
        return value

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("标题不能为空")
        return value.strip()


class TranscriptPair(InputModel):
    question: str = Field(max_length=5000, description="面试问题；不确定或缺失时留空")
    answer: str = Field(max_length=10000, description="候选人回答；不确定或缺失时留空")
    source_excerpt: str = Field(max_length=15000, description="对应原文片段，逐字引用")
    uncertainty: str = Field(max_length=2000, description="说话人或文字不确定之处；没有时为空")


class TranscriptDraft(BaseModel):
    pairs: list[TranscriptPair] = Field(max_length=100, description="从转写文本中整理的问答，等待用户确认")


class ConfirmPairs(InputModel):
    pairs: list[TranscriptPair] = Field(min_length=1, max_length=100)
    expected_revision: int = Field(ge=0)


class ReviewItem(BaseModel):
    pair_index: int = Field(ge=0, description="对应用户确认的问答索引，从 0 开始")
    observation: str = Field(description="有依据的观察")
    suggestion: str = Field(description="可执行的改进建议")


class SessionReview(BaseModel):
    summary: str = Field(description="整场面试总结，不推断最终结果")
    strengths: list[str] = Field(description="回答中体现的优点")
    improvements: list[ReviewItem] = Field(description="逐题改进建议及对应问答索引")
    missing_information: list[str] = Field(description="需要用户补充的信息")


class SessionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    project_id: UUID
    title: str
    raw_transcript: str
    draft_pairs: list[TranscriptPair] | None
    draft_pending: bool = False
    confirmed_pairs: list[TranscriptPair] | None
    review_result: SessionReview | None
    revision: int
    created_at: datetime


class SessionHistoryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    session_id: UUID
    revision: int
    confirmed_pairs: list[TranscriptPair] | None
    review_result: SessionReview | None
    created_at: datetime


class ConfirmedPairToLibrary(InputModel):
    pair_index: int = Field(ge=0)
    expected_revision: int = Field(ge=0)
    category: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=255)
    question_id: UUID | None = None


class PairQuestionLinkUpdate(InputModel):
    pair_index: int = Field(ge=0)
    expected_revision: int = Field(ge=0)
    question_id: UUID | None


class PairQuestionMatch(BaseModel):
    pair_index: int
    question_id: UUID
    question: str
    linked: bool


class PairQuestionMatches(BaseModel):
    revision: int
    matches: list[PairQuestionMatch]
