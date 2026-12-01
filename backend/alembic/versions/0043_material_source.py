"""Remember cloud document sources for manual updates."""
import sqlalchemy as sa
from alembic import op

revision = "0043_material_source"
down_revision = "0042_interview_materials"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("interview_materials", sa.Column("source_type", sa.String(20), nullable=True))
    op.add_column("interview_materials", sa.Column("source_ref", sa.Text(), nullable=True))

def downgrade():
    op.drop_column("interview_materials", "source_ref")
    op.drop_column("interview_materials", "source_type")
