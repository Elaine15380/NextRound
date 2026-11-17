"""Input and output for the personal interview library."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class InputModel(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class ProjectCreate(InputModel):
    company: str = Field(min_length=1, max_length=255)
    position: str = Field(min_length=1, max_length=255)
    job_description: str = Field(min_length=1, max_length=20000)


class UpdateModel(InputModel):
    @model_validator(mode="after")
    def reject_nulls(self):
        for name in self.model_fields_set - {"source_url"}:
            if getattr(self, name) is None:
                raise ValueError(f"{name} 不能为空")
        return self


class ProjectUpdate(UpdateModel):
    company: str | None = Field(default=None, min_length=1, max_length=255)
    position: str | None = Field(default=None, min_length=1, max_length=255)
    job_description: str | None = Field(default=None, min_length=1, max_length=20000)


class QuestionCreate(InputModel):
    content: str = Field(min_length=1, max_length=5000)
    category: str = Field(min_length=1, max_length=100)
    source: str = Field(default="用户添加", min_length=1, max_length=255)
    source_url: str | None = Field(default=None, max_length=2000)


class QuestionUpdate(UpdateModel):
    content: str | None = Field(default=None, min_length=1, max_length=5000)
    category: str | None = Field(default=None, min_length=1, max_length=100)
    source: str | None = Field(default=None, min_length=1, max_length=255)
    source_url: str | None = Field(default=None, max_length=2000)


class AnswerVersionCreate(InputModel):
    project_id: UUID | None = None
    title: str = Field(min_length=1, max_length=255)
    content: str = Field(min_length=1, max_length=20000)


class FactCreate(InputModel):
    content: str = Field(min_length=1, max_length=5000)


class FactUpdate(FactCreate):
    pass


class SuggestQuestionsCreate(InputModel):
    fact_ids: list[UUID] = Field(default_factory=list, max_length=50)


class ReadModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    created_at: datetime


class ProjectRead(ReadModel):
    company: str
    position: str
    job_description: str


class FactRead(ReadModel):
    content: str


class QuestionRead(ReadModel):
    content: str
    category: str
    source: str
    source_url: str | None


class AnswerVersionRead(ReadModel):
    question_id: UUID
    project_id: UUID | None
    title: str
    content: str
    source_session_id: UUID | None = None
    source_pair_index: int | None = None
    source_pair_snapshot: dict | None = None
