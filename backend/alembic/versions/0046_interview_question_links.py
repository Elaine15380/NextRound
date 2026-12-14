"""Save user-confirmed links from interview questions to the question bank."""

import sqlalchemy as sa
from alembic import op

revision = "0046_interview_question_links"
down_revision = "0045_chat_context"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("interview_sessions", sa.Column("question_links", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("interview_sessions", "question_links")
