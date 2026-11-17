"""Persist search results and explicit question provenance."""

import sqlalchemy as sa
from alembic import op

revision = "0031_interview_search_sources"
down_revision = "0030_interview_sessions"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "interview_search_runs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("project_id", sa.Uuid(), sa.ForeignKey("interview_projects.id"), nullable=False),
        sa.Column("sources", sa.JSON(), nullable=False),
        sa.Column("questions", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("interview_search_runs_user_id_idx", "interview_search_runs", ["user_id"])
    op.create_index("interview_search_runs_project_id_idx", "interview_search_runs", ["project_id"])
    op.create_table(
        "interview_question_sources",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("question_id", sa.Uuid(), sa.ForeignKey("interview_questions.id"), nullable=False),
        sa.Column("search_run_id", sa.Uuid(), sa.ForeignKey("interview_search_runs.id"), nullable=False),
        sa.Column("source_index", sa.Integer(), nullable=False),
        sa.Column("evidence", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    for column in ("user_id", "question_id", "search_run_id"):
        op.create_index(f"interview_question_sources_{column}_idx", "interview_question_sources", [column])


def downgrade():
    op.drop_table("interview_question_sources")
    op.drop_table("interview_search_runs")
