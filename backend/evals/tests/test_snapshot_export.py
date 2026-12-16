"""Synthetic tests for the read-only snapshot adapter."""

import importlib.util
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

ADAPTERS = Path(__file__).resolve().parents[1] / "adapters"
sys.path.insert(0, str(ADAPTERS))


@unittest.skipUnless(importlib.util.find_spec("sqlalchemy"), "requires existing backend dependencies")
class SnapshotTests(unittest.IsolatedAsyncioTestCase):
    async def test_inconsistent_answer_cannot_export(self):
        from snapshot_export import snapshot

        user_id, project_id, question_id, answer_id = [uuid4() for _ in range(4)]
        project = SimpleNamespace(id=project_id)
        question = SimpleNamespace(id=question_id)
        answer = SimpleNamespace(question_id=uuid4(), project_id=project_id)
        service = SimpleNamespace(require_owned=AsyncMock(side_effect=[project, question, answer]))
        with patch("snapshot_export.InterviewLibraryService", return_value=service), patch("snapshot_export.collect_evidence", new=AsyncMock()) as collect:
            with self.assertRaisesRegex(ValueError, "不匹配"):
                await snapshot(SimpleNamespace(), user_id, project_id, question_id, answer_id)
            collect.assert_not_awaited()

    async def test_missing_ocr_does_not_trigger_business_retrieval(self):
        from snapshot_export import snapshot

        user_id, project_id, question_id, answer_id = [uuid4() for _ in range(4)]
        project = SimpleNamespace(id=project_id)
        question = SimpleNamespace(id=question_id)
        answer = SimpleNamespace(question_id=question_id, project_id=None)
        service = SimpleNamespace(require_owned=AsyncMock(side_effect=[project, question, answer]))
        with patch("snapshot_export.InterviewLibraryService", return_value=service), patch("snapshot_export.project_inputs", new=AsyncMock(return_value=("", None, [], ["missing"]))), patch("snapshot_export.collect_evidence", new=AsyncMock()) as collect:
            with self.assertRaisesRegex(ValueError, "只读模式"):
                await snapshot(SimpleNamespace(), user_id, project_id, question_id, answer_id)
            collect.assert_not_awaited()
