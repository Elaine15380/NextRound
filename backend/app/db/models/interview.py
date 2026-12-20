"""Personal interview preparation and answer versions."""

import uuid

from sqlalchemy import JSON, Boolean, ForeignKey, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class InterviewProject(Base, TimestampMixin):
    __tablename__ = "interview_projects"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    company: Mapped[str] = mapped_column(String(255))
    position: Mapped[str] = mapped_column(String(255))
    job_description: Mapped[str] = mapped_column(Text)
    interview_record: Mapped[dict] = mapped_column(JSON, default=dict, server_default="{}")
    record_revision: Mapped[int] = mapped_column(default=0, server_default="0")


class InterviewProjectImage(Base, TimestampMixin):
    __tablename__ = "interview_project_images"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_projects.id"), index=True)
    filename: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(50))
    file_data: Mapped[bytes] = mapped_column(LargeBinary)
    extracted_text: Mapped[str | None] = mapped_column(Text, nullable=True)


class InterviewQuestion(Base, TimestampMixin):
    __tablename__ = "interview_questions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    content: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(100))
    tags: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    sort_order: Mapped[int | None] = mapped_column(nullable=True)
    source: Mapped[str] = mapped_column(String(255), default="用户添加")
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)


class InterviewTagOrder(Base):
    __tablename__ = "interview_tag_orders"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    paths: Mapped[list[str]] = mapped_column(JSON, default=list)


class InterviewAnswerVersion(Base, TimestampMixin):
    __tablename__ = "interview_answer_versions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_questions.id"), index=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("interview_projects.id"), nullable=True, index=True
    )
    title: Mapped[str] = mapped_column(String(255))
    content: Mapped[str] = mapped_column(Text)
    source_session_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("interview_sessions.id"), nullable=True)
    source_pair_index: Mapped[int | None] = mapped_column(nullable=True)
    source_pair_snapshot: Mapped[dict | None] = mapped_column(JSON, nullable=True)


class InterviewFact(Base, TimestampMixin):
    __tablename__ = "interview_facts"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    content: Mapped[str] = mapped_column(Text)


class InterviewResume(Base, TimestampMixin):
    __tablename__ = "interview_resumes"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("interview_projects.id"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(255))
    filename: Mapped[str] = mapped_column(String(255))
    content: Mapped[str] = mapped_column(Text)
    file_data: Mapped[bytes] = mapped_column(LargeBinary)


class InterviewResumeProject(Base):
    __tablename__ = "interview_resume_projects"
    resume_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_resumes.id", ondelete="CASCADE"), primary_key=True)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_projects.id", ondelete="CASCADE"), primary_key=True, unique=True)


class InterviewExperience(Base, TimestampMixin):
    __tablename__ = "interview_experiences"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    description: Mapped[str] = mapped_column(Text, default="", server_default="")


class InterviewResumeExperience(Base):
    __tablename__ = "interview_resume_experiences"
    resume_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_resumes.id", ondelete="CASCADE"), primary_key=True)
    experience_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_experiences.id", ondelete="CASCADE"), primary_key=True, index=True)


class InterviewMaterialExperience(Base):
    __tablename__ = "interview_material_experiences"
    material_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_materials.id", ondelete="CASCADE"), primary_key=True)
    experience_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_experiences.id", ondelete="CASCADE"), primary_key=True, index=True)


class InterviewMaterial(Base, TimestampMixin):
    """A user's project evidence, preserving the original and extracted text."""
    __tablename__ = "interview_materials"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    title: Mapped[str] = mapped_column(String(255))
    filename: Mapped[str] = mapped_column(String(255))
    content: Mapped[str] = mapped_column(Text)
    file_data: Mapped[bytes] = mapped_column(LargeBinary)
    source_type: Mapped[str | None] = mapped_column(String(20), nullable=True)
    source_ref: Mapped[str | None] = mapped_column(Text, nullable=True)
    resume_ids: Mapped[list[str]] = mapped_column(JSON, default=list)
    project_ids: Mapped[list[str]] = mapped_column(JSON, default=list)


class InterviewSession(Base, TimestampMixin):
    """Raw transcript and user-confirmed interpretation of an interview."""

    __tablename__ = "interview_sessions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_projects.id"), index=True)
    title: Mapped[str] = mapped_column(String(255))
    raw_transcript: Mapped[str] = mapped_column(Text)
    draft_pairs: Mapped[list | None] = mapped_column(JSON, nullable=True)
    draft_pending: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    confirmed_pairs: Mapped[list | None] = mapped_column(JSON, nullable=True)
    question_links: Mapped[dict[str, str] | None] = mapped_column(JSON, nullable=True)
    review_result: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    revision: Mapped[int] = mapped_column(default=0)


class InterviewSearchRun(Base, TimestampMixin):
    """Unconfirmed search results, retained with their source snippets."""

    __tablename__ = "interview_search_runs"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_projects.id"), index=True)
    sources: Mapped[list] = mapped_column(JSON)
    questions: Mapped[list] = mapped_column(JSON)


class InterviewQuestionSource(Base, TimestampMixin):
    """User-confirmed question's traceable source snapshot."""

    __tablename__ = "interview_question_sources"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_questions.id"), index=True)
    search_run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_search_runs.id"), index=True)
    source_index: Mapped[int] = mapped_column()
    evidence: Mapped[str] = mapped_column(Text)


class InterviewSessionHistory(Base, TimestampMixin):
    __tablename__ = "interview_session_history"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_sessions.id"), index=True)
    revision: Mapped[int] = mapped_column()
    confirmed_pairs: Mapped[list | None] = mapped_column(JSON, nullable=True)
    review_result: Mapped[dict | None] = mapped_column(JSON, nullable=True)
