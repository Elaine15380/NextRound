"""Personal interview preparation and answer versions."""

import uuid

from sqlalchemy import JSON, ForeignKey, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class InterviewProject(Base, TimestampMixin):
    __tablename__ = "interview_projects"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    company: Mapped[str] = mapped_column(String(255))
    position: Mapped[str] = mapped_column(String(255))
    job_description: Mapped[str] = mapped_column(Text)


class InterviewQuestion(Base, TimestampMixin):
    __tablename__ = "interview_questions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    content: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(100))
    tags: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    source: Mapped[str] = mapped_column(String(255), default="用户添加")
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)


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


class InterviewSession(Base, TimestampMixin):
    """Raw transcript and user-confirmed interpretation of an interview."""

    __tablename__ = "interview_sessions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("interview_projects.id"), index=True)
    title: Mapped[str] = mapped_column(String(255))
    raw_transcript: Mapped[str] = mapped_column(Text)
    draft_pairs: Mapped[list | None] = mapped_column(JSON, nullable=True)
    confirmed_pairs: Mapped[list | None] = mapped_column(JSON, nullable=True)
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
