"""Search records and user-confirmed candidate questions."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.agents.interview_sources import SourcedQuestion


class SearchRunRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    project_id: UUID
    sources: list[dict[str, str]]
    questions: list[SourcedQuestion]
    created_at: datetime


class ConfirmSearchQuestion(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    candidate_index: int = Field(ge=0)
    content: str = Field(min_length=1, max_length=5000)
    category: str = Field(min_length=1, max_length=100)
    question_id: UUID | None = None


class QuestionSourceRead(BaseModel):
    search_run_id: UUID
    project_id: UUID
    retrieved_at: datetime
    url: str
    title: str
    snippet: str
    evidence: str
