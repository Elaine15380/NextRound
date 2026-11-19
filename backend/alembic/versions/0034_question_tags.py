"""Add multiple tags while retaining existing question categories."""
import sqlalchemy as sa
from alembic import op
revision = "0034_question_tags"
down_revision = "0033_interview_resumes"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("interview_questions", sa.Column("tags", sa.JSON(), nullable=False, server_default="[]"))
    op.execute("UPDATE interview_questions SET tags = json_build_array(category) WHERE category IS NOT NULL AND btrim(category) <> ''")


def downgrade():
    op.drop_column("interview_questions", "tags")
