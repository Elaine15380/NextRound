"""Add user-owned experiences and their resume and material links."""

import sqlalchemy as sa
from alembic import op

revision = "0047_interview_experiences"
down_revision = "0046_interview_question_links"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "interview_experiences",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_interview_experiences_user_id", "interview_experiences", ["user_id"])
    for table, column, target in (
        ("interview_resume_experiences", "resume_id", "interview_resumes.id"),
        ("interview_material_experiences", "material_id", "interview_materials.id"),
    ):
        op.create_table(table,
            sa.Column(column, sa.Uuid(), sa.ForeignKey(target, ondelete="CASCADE"), primary_key=True),
            sa.Column("experience_id", sa.Uuid(), sa.ForeignKey("interview_experiences.id", ondelete="CASCADE"), primary_key=True),
        )
        op.create_index(f"ix_{table}_experience_id", table, ["experience_id"])


def downgrade():
    op.drop_table("interview_material_experiences")
    op.drop_table("interview_resume_experiences")
    op.drop_table("interview_experiences")
