"""Allow users to persist the order of interview questions."""
import sqlalchemy as sa
from alembic import op

revision = "0040_question_sort_order"
down_revision = "0039_interview_draft_pending"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("interview_questions", sa.Column("sort_order", sa.Integer(), nullable=True))


def downgrade():
    op.drop_column("interview_questions", "sort_order")
