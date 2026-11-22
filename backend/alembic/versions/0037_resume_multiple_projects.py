"""Allow a resume to belong to multiple projects without changing existing data."""
import sqlalchemy as sa
from alembic import op

revision = "0037_resume_multiple_projects"
down_revision = "0036_project_jd_images"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "interview_resume_projects",
        sa.Column("resume_id", sa.Uuid(), sa.ForeignKey("interview_resumes.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("project_id", sa.Uuid(), sa.ForeignKey("interview_projects.id", ondelete="CASCADE"), primary_key=True, unique=True),
    )
    op.execute("INSERT INTO interview_resume_projects (resume_id, project_id) SELECT id, project_id FROM interview_resumes WHERE project_id IS NOT NULL")


def downgrade():
    # The old schema supports only one project per resume; preserve its existing first association.
    op.drop_table("interview_resume_projects")
