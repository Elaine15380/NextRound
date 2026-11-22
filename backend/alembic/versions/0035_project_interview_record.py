"""Add interview timeline and rounds without changing existing projects."""
import sqlalchemy as sa
from alembic import op

revision = "0035_project_interview_record"
down_revision = "0034_question_tags"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("interview_projects", sa.Column("interview_record", sa.JSON(), nullable=False, server_default="{}"))
    op.add_column("interview_projects", sa.Column("record_revision", sa.Integer(), nullable=False, server_default="0"))


def downgrade():
    op.drop_column("interview_projects", "record_revision")
    op.drop_column("interview_projects", "interview_record")
