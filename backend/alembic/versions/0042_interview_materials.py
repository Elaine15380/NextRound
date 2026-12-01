"""Store project evidence and its associations."""
import sqlalchemy as sa
from alembic import op

revision = "0042_interview_materials"
down_revision = "0041_tag_order"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "interview_materials",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("file_data", sa.LargeBinary(), nullable=False),
        sa.Column("resume_ids", sa.JSON(), nullable=False),
        sa.Column("project_ids", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_interview_materials_user_id", "interview_materials", ["user_id"])


def downgrade():
    op.drop_index("ix_interview_materials_user_id", table_name="interview_materials")
    op.drop_table("interview_materials")
