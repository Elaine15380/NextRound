"""Input and output for the personal interview library."""

from datetime import date as Date, datetime
from uuid import UUID
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator, model_validator


def answer_version_title(title: str, project_id: UUID | None) -> str:
    """Present older imported, unassociated answers as the base version."""
    return "基础版" if title == "导入版" and project_id is None else title


class InputModel(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class ProjectCreate(InputModel):
    resume_id: UUID | None = None
    company: str = Field(min_length=1, max_length=255)
    position: str = Field(min_length=1, max_length=255)
    job_description: str = Field(min_length=1, max_length=20000)


class ProjectWithImagesCreate(InputModel):
    resume_id: UUID | None = None
    company: str = Field(min_length=1, max_length=255)
    position: str = Field(min_length=1, max_length=255)
    job_description: str = Field(default="", max_length=20000)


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


class TagModel(InputModel):
    tags: list[str] = Field(default_factory=list, max_length=30)

    @field_validator("tags")
    @classmethod
    def validate_tags(cls, tags):
        result = []
        for tag in tags:
            tag = tag.strip().lstrip("#").strip()
            if not tag or len(tag) > 50 or "\n" in tag or "\r" in tag:
                raise ValueError("标签需为 1 到 50 个字符")
            if tag not in result:
                result.append(tag)
        return result


class QuestionCreate(TagModel):
    content: str = Field(min_length=1, max_length=5000)
    category: str = Field(min_length=1, max_length=100)
    source: str = Field(default="用户添加", min_length=1, max_length=255)
    source_url: str | None = Field(default=None, max_length=2000)


class QuestionUpdate(UpdateModel):
    tags: list[str] | None = Field(default=None, max_length=30)

    @field_validator("tags")
    @classmethod
    def validate_tags(cls, tags):
        return TagModel.validate_tags(tags) if tags is not None else tags

    content: str | None = Field(default=None, min_length=1, max_length=5000)
    category: str | None = Field(default=None, min_length=1, max_length=100)
    source: str | None = Field(default=None, min_length=1, max_length=255)
    source_url: str | None = Field(default=None, max_length=2000)


class AnswerVersionCreate(InputModel):
    project_id: UUID | None = None
    title: str = Field(min_length=1, max_length=255)
    content: str = Field(min_length=1, max_length=20000)


class AnswerVersionUpdate(AnswerVersionCreate):
    pass


class FactCreate(InputModel):
    content: str = Field(min_length=1, max_length=5000)


class FactUpdate(FactCreate):
    pass


class SuggestQuestionsCreate(InputModel):
    fact_ids: list[UUID] = Field(default_factory=list, max_length=50)
    resume_id: UUID | None = None


class ReadModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    created_at: datetime


class ProjectRead(ReadModel):
    jd_ocr_pending: bool = False
    company: str
    position: str
    job_description: str


class ProjectImageRead(ReadModel):
    filename: str
    content_type: str


class FactRead(ReadModel):
    content: str


class QuestionRead(ReadModel):
    content: str
    category: str
    tags: list[str] = Field(default_factory=list)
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

    @field_validator("title")
    @classmethod
    def normalize_imported_title(cls, title: str, info: ValidationInfo) -> str:
        return answer_version_title(title, info.data.get("project_id"))


class ResumeRead(ReadModel):
    project_id: UUID | None
    project_ids: list[UUID] = Field(default_factory=list)
    title: str
    filename: str
    content: str


class ResumeUpdate(InputModel):
    project_ids: list[UUID] | None = Field(default=None, max_length=1000)
    title: str = Field(min_length=1, max_length=255)
    content: str = Field(min_length=1, max_length=20000)
    project_id: UUID | None = None


class ImportedQuestion(TagModel):
    content: str = Field(min_length=1, max_length=5000)
    answer: str = Field(default="", max_length=20000)


class QuestionImport(InputModel):
    source: Literal["用户添加", "用户导入"] = "用户导入"
    questions: list[ImportedQuestion] = Field(min_length=1, max_length=500)


class TimelineEntry(InputModel):
    id: UUID
    date: Date | None = None
    event: str = Field(min_length=1, max_length=500)
    notes: str = Field(default="", max_length=5000)


class InterviewRound(InputModel):
    id: UUID
    name: str = Field(min_length=1, max_length=100)
    date: Date | None = None
    result: str = Field(default="", max_length=255)
    questions: str = Field(default="", max_length=20000)
    summary: str = Field(default="", max_length=20000)
    session_id: UUID | None = None
    conversation_id: UUID | None = None


class InterviewRecord(InputModel):
    result: str = Field(default="", max_length=255)
    timeline: list[TimelineEntry] = Field(default_factory=list, max_length=200)
    rounds: list[InterviewRound] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def unique_ids(self):
        for items in (self.timeline, self.rounds):
            if len({item.id for item in items}) != len(items):
                raise ValueError("记录标识重复")
        return self


class InterviewRecordUpdate(InterviewRecord):
    expected_revision: int = Field(ge=0)


class InterviewRecordRead(InterviewRecord):
    revision: int
