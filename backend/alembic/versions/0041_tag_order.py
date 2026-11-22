"""Persist each user's question-library tag order."""
import sqlalchemy as sa
from alembic import op

revision = "0041_tag_order"
down_revision = "0040_question_sort_order"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("interview_tag_orders", sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True), sa.Column("paths", sa.JSON(), nullable=False))


def downgrade():
    op.drop_table("interview_tag_orders")
