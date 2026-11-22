"""Store original JD images without OCR."""
import sqlalchemy as sa
from alembic import op

revision = "0036_project_jd_images"
down_revision = "0035_project_interview_record"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("interview_project_images",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("project_id", sa.Uuid(), sa.ForeignKey("interview_projects.id"), nullable=False),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("content_type", sa.String(50), nullable=False),
        sa.Column("file_data", sa.LargeBinary(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_interview_project_images_user_id", "interview_project_images", ["user_id"])
    op.create_index("ix_interview_project_images_project_id", "interview_project_images", ["project_id"])


def downgrade():
    op.drop_table("interview_project_images")
