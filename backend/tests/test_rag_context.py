"""The model receives references as data without relaxing fact protections."""
import json
import unittest
from unittest.mock import AsyncMock
from app.agents.interview_preparation import PreparationQuestions, suggest_questions
from app.agents.interview_session import extract_transcript
from app.schemas.interview_session import TranscriptDraft


class RagContextTest(unittest.IsolatedAsyncioTestCase):
    async def test_preparation_receives_retrieved_evidence(self):
        structured = type("Structured", (), {})()
        structured.ainvoke = AsyncMock(return_value=PreparationQuestions(questions=["请介绍项目"]))
        model = type("Model", (), {"with_structured_output": lambda self, *_args, **_kwargs: structured})()
        evidence = [{"type": "material", "id": "1", "title": "项目资料", "text": "团队做过调研"}]
        await suggest_questions(model, "岗位", [], None, evidence)
        messages = structured.ainvoke.await_args.args[0]
        self.assertEqual(json.loads(messages[1].content)["reference_materials"], evidence)
        self.assertNotIn("团队工作不等于个人职责", messages[0].content)

    async def test_transcript_only_uses_recording_as_source(self):
        structured = type("Structured", (), {})()
        structured.ainvoke = AsyncMock(return_value=TranscriptDraft(pairs=[]))
        model = type("Model", (), {"with_structured_output": lambda self, *_args, **_kwargs: structured})()
        evidence = [{"title": "背景", "text": "不在转写中的信息"}]
        await extract_transcript(model, "面试原文", evidence)
        messages = structured.ainvoke.await_args.args[0]
        self.assertEqual(json.loads(messages[1].content)["reference_materials"], evidence)
        self.assertIn("不得据此补写", messages[0].content)
