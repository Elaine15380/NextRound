"""Store per-user semantic vectors in the existing database."""
import sqlalchemy as sa
from alembic import op

revision = "0044_interview_vectors"
down_revision = "0043_material_source"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("interview_vectors",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("model", sa.String(80), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("embedding", sa.JSON(), nullable=False),
        sa.UniqueConstraint("user_id", "model", "content_hash"))
    op.create_index("ix_interview_vectors_user_id", "interview_vectors", ["user_id"])


def downgrade():
    op.drop_table("interview_vectors")
