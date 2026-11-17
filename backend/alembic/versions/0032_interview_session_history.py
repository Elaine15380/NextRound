"""Retain previous confirmed interview answers and review results."""

import sqlalchemy as sa
from alembic import op

revision = "0032_interview_session_history"
down_revision = "0031_interview_search_sources"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "interview_session_history",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("session_id", sa.Uuid(), sa.ForeignKey("interview_sessions.id"), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("confirmed_pairs", sa.JSON(), nullable=True),
        sa.Column("review_result", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("interview_session_history_user_id_idx", "interview_session_history", ["user_id"])
    op.create_index("interview_session_history_session_id_idx", "interview_session_history", ["session_id"])


def downgrade():
    op.drop_table("interview_session_history")
