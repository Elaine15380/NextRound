"""Opt-in PostgreSQL migration smoke test; all schema changes are rolled back."""

import importlib.util
import os
import unittest
from pathlib import Path
from uuid import uuid4

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect, text


@unittest.skipUnless(os.getenv("RUN_INTERVIEW_PG_TEST") == "1", "PostgreSQL test is opt-in")
class InterviewMigrationTest(unittest.TestCase):
    def test_upgrade_in_rolled_back_schema(self):
        from app.core.config import settings

        path = Path(__file__).resolve().parents[1] / "alembic/versions/0028_interview_library.py"
        spec = importlib.util.spec_from_file_location("interview_migration", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        engine = create_engine(settings.DATABASE_URL_SYNC)
        try:
            with engine.connect() as connection:
                transaction = connection.begin()
                try:
                    schema = "interview_test_" + uuid4().hex
                    connection.execute(text(f'CREATE SCHEMA "{schema}"'))
                    connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
                    connection.execute(text("CREATE TABLE users (id UUID PRIMARY KEY)"))
                    module.op = Operations(MigrationContext.configure(connection))
                    module.upgrade()
                    inspector = inspect(connection)
                    self.assertEqual(
                        set(inspector.get_table_names(schema=schema)),
                        {"users", "interview_projects", "interview_questions", "interview_answer_versions"},
                    )
                    foreign_keys = inspector.get_foreign_keys("interview_answer_versions", schema=schema)
                    self.assertEqual(len(foreign_keys), 3)
                finally:
                    transaction.rollback()
        finally:
            engine.dispose()
