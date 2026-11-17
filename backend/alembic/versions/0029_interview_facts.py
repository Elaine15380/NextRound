"""Store user-confirmed personal facts."""

import sqlalchemy as sa
from alembic import op

revision = "0029_interview_facts"
down_revision = "0028_interview_library"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "interview_facts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("interview_facts_user_id_idx", "interview_facts", ["user_id"])


def downgrade():
    op.drop_table("interview_facts")
