"""Track unconfirmed interview question drafts without removing prior versions."""
import sqlalchemy as sa
from alembic import op

revision = "0039_interview_draft_pending"
down_revision = "0038_jd_image_ocr_cache"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("interview_sessions", sa.Column("draft_pending", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    op.drop_column("interview_sessions", "draft_pending")
