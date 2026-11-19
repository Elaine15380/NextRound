"""Save independent resume versions with their original files."""
import sqlalchemy as sa
from alembic import op
revision = "0033_interview_resumes"
down_revision = "0032_interview_session_history"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("interview_resumes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("project_id", sa.Uuid(), sa.ForeignKey("interview_projects.id"), nullable=True),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("file_data", sa.LargeBinary(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_interview_resumes_user_id", "interview_resumes", ["user_id"])
    op.create_index("ix_interview_resumes_project_id", "interview_resumes", ["project_id"])


def downgrade():
    op.drop_table("interview_resumes")
