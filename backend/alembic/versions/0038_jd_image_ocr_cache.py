"""Cache locally extracted JD text while preserving original images."""
from alembic import op
import sqlalchemy as sa

revision = "0038_jd_image_ocr_cache"
down_revision = "0037_resume_multiple_projects"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("interview_project_images", sa.Column("extracted_text", sa.Text(), nullable=True))


def downgrade():
    op.drop_column("interview_project_images", "extracted_text")
