"""The additive experience migration preserves legacy data (SQLite in memory)."""

import importlib.util
import unittest
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect, text


class ExperienceMigrationTest(unittest.TestCase):
    def test_legacy_records_and_links_are_preserved(self):
        path = Path("alembic/versions/0047_interview_experiences.py")
        if not path.exists():
            path = Path("backend") / path
        spec = importlib.util.spec_from_file_location("experience_migration", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        engine = create_engine("sqlite:///:memory:")
        with engine.begin() as connection:
            connection.execute(text("CREATE TABLE users (id CHAR(32) PRIMARY KEY)"))
            connection.execute(text("CREATE TABLE interview_resumes (id CHAR(32) PRIMARY KEY, content TEXT)"))
            connection.execute(text("CREATE TABLE interview_materials (id CHAR(32) PRIMARY KEY, content TEXT, project_ids TEXT)"))
            connection.execute(text("INSERT INTO interview_resumes VALUES ('resume', 'original resume')"))
            connection.execute(text("INSERT INTO interview_materials VALUES ('material', 'original content', '[\"legacy-project\"]')"))
            module.op = Operations(MigrationContext.configure(connection))
            module.upgrade()
            self.assertTrue({"interview_experiences", "interview_resume_experiences", "interview_material_experiences"} <= set(inspect(connection).get_table_names()))
            self.assertEqual(connection.execute(text("SELECT content FROM interview_resumes")).scalar_one(), "original resume")
            self.assertEqual(connection.execute(text("SELECT content, project_ids FROM interview_materials")).one(), ("original content", '["legacy-project"]'))
            self.assertEqual(connection.execute(text("SELECT count(*) FROM interview_experiences")).scalar_one(), 0)
        engine.dispose()


if __name__ == "__main__": unittest.main()
