"""Store interview transcripts and user-confirmed reviews."""

import sqlalchemy as sa
from alembic import op

revision = "0030_interview_sessions"
down_revision = "0029_interview_facts"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "interview_sessions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("project_id", sa.Uuid(), sa.ForeignKey("interview_projects.id"), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("raw_transcript", sa.Text(), nullable=False),
        sa.Column("draft_pairs", sa.JSON(), nullable=True),
        sa.Column("confirmed_pairs", sa.JSON(), nullable=True),
        sa.Column("review_result", sa.JSON(), nullable=True),
        sa.Column("revision", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("interview_sessions_user_id_idx", "interview_sessions", ["user_id"])
    op.create_index("interview_sessions_project_id_idx", "interview_sessions", ["project_id"])
    op.add_column("interview_answer_versions", sa.Column("source_session_id", sa.Uuid(), nullable=True))
    op.add_column("interview_answer_versions", sa.Column("source_pair_index", sa.Integer(), nullable=True))
    op.add_column("interview_answer_versions", sa.Column("source_pair_snapshot", sa.JSON(), nullable=True))
    op.create_foreign_key("interview_answer_versions_source_session_id_fkey", "interview_answer_versions", "interview_sessions", ["source_session_id"], ["id"])


def downgrade():
    op.drop_constraint("interview_answer_versions_source_session_id_fkey", "interview_answer_versions", type_="foreignkey")
    op.drop_column("interview_answer_versions", "source_pair_index")
    op.drop_column("interview_answer_versions", "source_pair_snapshot")
    op.drop_column("interview_answer_versions", "source_session_id")
    op.drop_table("interview_sessions")
