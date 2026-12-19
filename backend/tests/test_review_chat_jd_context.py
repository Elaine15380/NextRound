"""Chat continuation and interview context tests that use no external models."""

import unittest
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

from app.services.agent_session import AgentSession
from app.services.interview_chat_context import ChatInput, build_chat_input, optimization_query, followup_query


class ReviewChatContextTest(unittest.IsolatedAsyncioTestCase):
    def test_followup_uses_user_context_and_respects_new_topics(self):
        history = [
            {"role": "user", "content": '优化\n{"问题":"介绍 示例公司","回答":"库存盘点流程"}'},
            {"role": "assistant", "content": "虚构的其他内容"},
            {"role": "user", "content": "改成口述版"},
        ]
        query = followup_query("再改得自然一些", history)
        self.assertIn("库存盘点流程", query)
        self.assertNotIn("虚构的其他内容", query)
        self.assertEqual(followup_query("换个项目介绍示例平台经历", history), "换个项目介绍示例平台经历")
        self.assertEqual(followup_query("解释什么是数据库索引", history), "解释什么是数据库索引")

    def test_optimization_query_uses_answer_without_followup_or_untrusted_prompt(self):
        message = '固定提示\n{"问题":"项目介绍？","回答":"库存盘点流程","公司":"示例"}'
        self.assertIn("库存盘点流程", optimization_query("项目介绍？", message))
        self.assertIn("项目介绍？", optimization_query("另一个问题", message))
        self.assertIn("库存盘点流程", optimization_query("另一个问题", message))
    async def test_review_pins_resume_and_only_passes_source_label_to_client(self):
        user_id, conversation_id, record_id, project_id, resume_id = [uuid4() for _ in range(5)]
        conversation = SimpleNamespace(user_id=user_id, interview_context=None)
        db = SimpleNamespace(execute=AsyncMock(return_value=Mock(
            scalar_one_or_none=Mock(return_value=conversation)
        )))

        @asynccontextmanager
        async def db_context():
            yield db

        library = SimpleNamespace(
            get_project=AsyncMock(return_value=SimpleNamespace(id=project_id, company="公司", position="岗位")),
            get_project_resume=AsyncMock(return_value=SimpleNamespace(id=resume_id)),
            get_effective_jd=AsyncMock(return_value="缓存的 JD 图片文字"),
        )
        review = SimpleNamespace(
            id=record_id, title="一面", project_id=project_id,
            confirmed_pairs=[{"question": "问题", "answer": "回答"}],
        )
        with (
            patch("app.services.interview_chat_context.get_db_context", db_context),
            patch("app.services.interview_chat_context.InterviewLibraryService", return_value=library),
            patch("app.services.interview_chat_context.InterviewSessionService", return_value=SimpleNamespace(
                get=AsyncMock(return_value=review)
            )),
            patch("app.services.interview_chat_context.retrieve_evidence", new=AsyncMock(return_value=[])) as retrieve,
        ):
            result = await build_chat_input(
                user_id, conversation_id, "请复盘本轮面试。",
                project_id=None, review_session_id=record_id, optimization_question=None,
            )
            self.assertIn("缓存的 JD 图片文字", result.prompt)
            self.assertNotIn("缓存的 JD 图片文字", str(result.sources))
            self.assertEqual([source["type"] for source in result.sources], ["job_description", "confirmed_pairs"])
            self.assertEqual(retrieve.await_args.args[3], project_id)
            self.assertEqual(retrieve.await_args.kwargs["pinned_resume_id"], resume_id)

            library.get_project_resume.return_value = SimpleNamespace(id=uuid4())
            await build_chat_input(
                user_id, conversation_id, "继续讨论",
                project_id=None, review_session_id=None, optimization_question=None,
            )
            self.assertEqual(retrieve.await_args.args[3], project_id)
            self.assertEqual(retrieve.await_args.kwargs["pinned_resume_id"], resume_id)
            library.get_project_resume.assert_awaited_once()

    async def test_switching_reloads_only_the_selected_history_and_saves_turn_sources(self):
        user = SimpleNamespace(id=uuid4(), email="test@example.invalid")
        first, second, fresh = [uuid4() for _ in range(3)]
        first_msg, second_msg, fresh_msg = [uuid4() for _ in range(3)]
        session = AgentSession(SimpleNamespace(), user)
        session._stream_agent_response = AsyncMock(return_value="模型回复")
        sources = [{"id": "r1", "type": "resume", "title": "简历 A", "text": "原始片段"}]
        with (
            patch("app.services.agent_session.persist_user_turn", new=AsyncMock(side_effect=[
                (str(first), False, first_msg), (str(second), False, second_msg), (str(fresh), True, fresh_msg),
            ])) as persist,
            patch("app.services.agent_session.load_conversation_history", new=AsyncMock(side_effect=[
                [{"role": "user", "content": "A 的历史"}], [{"role": "user", "content": "B 的历史"}], [],
            ])) as history,
            patch("app.services.agent_session.build_chat_input", new=AsyncMock(return_value=ChatInput("本轮模型输入", sources))),
            patch("app.services.agent_session.persist_assistant_turn", new=AsyncMock()) as save,
            patch("app.services.agent_session.send_event", new=AsyncMock()),
            patch("app.services.agent_session.get_agent"),
        ):
            for selected in (str(first), str(second), None):
                await session.process_message({"conversation_id": selected, "message": "继续"})
            self.assertIsNone(persist.await_args.kwargs["current_conversation_id"])
            self.assertEqual([call.args[0] for call in history.await_args_list], [first, second, fresh])
            self.assertEqual([call.kwargs["history"] for call in session._stream_agent_response.await_args_list], [
                [{"role": "user", "content": "A 的历史"}], [{"role": "user", "content": "B 的历史"}], [],
            ])
            self.assertEqual(save.await_args.kwargs["reference_snapshot"], {"user_id": str(user.id), "sources": sources})
