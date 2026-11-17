"""Add personal interview projects, questions, and answer versions."""

import sqlalchemy as sa
from alembic import op

revision = "0028_interview_library"
down_revision = "0027_user_magic_link_epoch"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table, columns in (
        ("interview_projects", [sa.Column("company", sa.String(255), nullable=False), sa.Column("position", sa.String(255), nullable=False), sa.Column("job_description", sa.Text(), nullable=False)]),
        ("interview_questions", [sa.Column("content", sa.Text(), nullable=False), sa.Column("category", sa.String(100), nullable=False), sa.Column("source", sa.String(255), nullable=False), sa.Column("source_url", sa.Text(), nullable=True)]),
        ("interview_answer_versions", [sa.Column("question_id", sa.Uuid(), sa.ForeignKey("interview_questions.id"), nullable=False), sa.Column("project_id", sa.Uuid(), sa.ForeignKey("interview_projects.id"), nullable=True), sa.Column("title", sa.String(255), nullable=False), sa.Column("content", sa.Text(), nullable=False)]),
    ):
        op.create_table(
            table,
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
            *columns,
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index(f"{table}_user_id_idx", table, ["user_id"])
    op.create_index("interview_answer_versions_question_id_idx", "interview_answer_versions", ["question_id"])
    op.create_index("interview_answer_versions_project_id_idx", "interview_answer_versions", ["project_id"])


def downgrade() -> None:
    op.drop_table("interview_answer_versions")
    op.drop_table("interview_questions")
    op.drop_table("interview_projects")
