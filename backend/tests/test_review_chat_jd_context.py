"""Review context is loaded privately on the backend and not sent to the client."""
import unittest
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from app.services.agent_session import AgentSession


class ReviewChatContextTest(unittest.IsolatedAsyncioTestCase):
    async def test_jd_is_sent_to_model_but_not_echoed_in_chat(self):
        user = SimpleNamespace(id=uuid4(), email="test@example.invalid")
        record_id, project_id = uuid4(), uuid4()
        @asynccontextmanager
        async def db_context():
            yield object()
        service = SimpleNamespace(
            get=AsyncMock(return_value=SimpleNamespace(project_id=project_id, confirmed_pairs=[{"question": "问题", "answer": "回答"}])),
            library=SimpleNamespace(get_project=AsyncMock(return_value=SimpleNamespace(company="公司", position="岗位")), get_effective_jd=AsyncMock(return_value="缓存的 JD 图片文字")),
        )
        agent = AgentSession(SimpleNamespace(), user)
        agent._stream_agent_response = AsyncMock(return_value="复盘结果")
        prompt = "请复盘本轮面试。"
        with patch("app.services.agent_session.persist_user_turn", new=AsyncMock(return_value=("conversation", True, None))) as persist, patch("app.services.agent_session.persist_assistant_turn", new=AsyncMock(return_value=None)), patch("app.services.agent_session.send_event", new=AsyncMock()) as events, patch("app.services.agent_session.get_agent", return_value=SimpleNamespace(model_name="deepseek-flash")), patch("app.db.session.get_db_context", db_context), patch("app.services.interview_session.InterviewSessionService", return_value=service), patch("app.services.interview_retrieval.retrieve_evidence", new=AsyncMock(return_value=[])) as retrieve:
            await agent.process_message({"message": prompt, "review_session_id": str(record_id), "model": "deepseek-flash"})
        self.assertEqual(persist.await_args.args[1], prompt)
        self.assertIn("缓存的 JD 图片文字", agent._stream_agent_response.await_args.args[1])
        self.assertNotIn("缓存的 JD 图片文字", str(events.await_args_list))
        service.library.get_effective_jd.assert_awaited_once_with(user.id, project_id)
        self.assertEqual(retrieve.await_args.args[3], project_id)
        self.assertEqual(agent._conversation_projects["conversation"], project_id)
