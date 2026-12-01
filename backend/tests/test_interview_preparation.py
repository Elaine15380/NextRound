"""Preparation prompt uses confirmed facts and a simulated model."""

import asyncio
import json

from app.agents.interview_preparation import PreparationQuestions, suggest_questions


def test_suggest_questions_uses_input_without_network():
    class FakeModel:
        def with_structured_output(self, schema, *, method):
            assert schema is PreparationQuestions and method == "function_calling"
            return self

        async def ainvoke(self, messages):
            assert json.loads(messages[1].content) == {
                "job_description": "产品经理", "confirmed_facts": ["做过访谈"], "selected_resume": None, "reference_materials": []
            }
            return PreparationQuestions(questions=["请介绍你的访谈经历。"])

    result = asyncio.run(suggest_questions(FakeModel(), "产品经理", ["做过访谈"]))
    assert result.questions == ["请介绍你的访谈经历。"]
