"""Persist interview chat scope and private message reference snapshots."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0045_chat_context"
down_revision = "0044_interview_vectors"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("conversations", sa.Column("interview_context", JSONB, nullable=True))
    op.add_column("messages", sa.Column("reference_snapshot", JSONB, nullable=True))
    # Older review chats can be identified from the round that links to them.
    # Capture the resume currently assigned to the recovered project.
    op.execute("""
        UPDATE conversations AS c
        SET interview_context = jsonb_build_object(
            'project_id', matches.project_id, 'resume_id', rp.resume_id
        )
        FROM (
            SELECT c.id AS conversation_id, min(p.id::text)::uuid AS project_id
            FROM conversations AS c
            JOIN interview_projects AS p ON p.user_id = c.user_id
            CROSS JOIN LATERAL jsonb_array_elements(
                CASE WHEN jsonb_typeof(p.interview_record::jsonb -> 'rounds') = 'array'
                     THEN p.interview_record::jsonb -> 'rounds'
                     ELSE '[]'::jsonb END
            ) AS rounds(entry)
            WHERE rounds.entry ->> 'conversation_id' = c.id::text
            GROUP BY c.id
            HAVING count(DISTINCT p.id) = 1
        ) AS matches
        LEFT JOIN interview_resume_projects AS rp ON rp.project_id = matches.project_id
        WHERE c.id = matches.conversation_id
    """)


def downgrade():
    op.drop_column("messages", "reference_snapshot")
    op.drop_column("conversations", "interview_context")
