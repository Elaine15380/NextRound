"""Answer deletion preserves question scoping and ownership checks."""

import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

from app.core.exceptions import NotFoundError
from app.services.interview_library import InterviewLibraryService


class DeleteAnswerVersionTest(unittest.IsolatedAsyncioTestCase):
    async def test_deletes_only_the_owned_answer_for_the_requested_question(self):
        db = SimpleNamespace(delete=AsyncMock(), flush=AsyncMock())
        service = InterviewLibraryService(db)
        user, question, answer_id = uuid4(), uuid4(), uuid4()
        answer = SimpleNamespace(question_id=question)
        service.get_question = AsyncMock()
        service.require_owned = AsyncMock(return_value=answer)

        await service.delete_answer(user, question, answer_id)

        service.get_question.assert_awaited_once_with(user, question)
        self.assertEqual(service.require_owned.await_args.args[1:], (user, answer_id))
        db.delete.assert_awaited_once_with(answer)
        db.flush.assert_awaited_once()

    async def test_rejects_answer_from_another_question(self):
        db = SimpleNamespace(delete=AsyncMock(), flush=AsyncMock())
        service = InterviewLibraryService(db)
        service.get_question = AsyncMock()
        service.require_owned = AsyncMock(return_value=SimpleNamespace(question_id=uuid4()))

        with self.assertRaises(NotFoundError):
            await service.delete_answer(uuid4(), uuid4(), uuid4())
        db.delete.assert_not_awaited()

    async def test_rejects_answer_not_owned_by_user(self):
        db = SimpleNamespace(delete=AsyncMock(), flush=AsyncMock())
        service = InterviewLibraryService(db)
        service.get_question = AsyncMock()
        service.require_owned = AsyncMock(side_effect=NotFoundError(message="记录不存在"))

        with self.assertRaises(NotFoundError):
            await service.delete_answer(uuid4(), uuid4(), uuid4())
        db.delete.assert_not_awaited()
