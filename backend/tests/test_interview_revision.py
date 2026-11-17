"""回答改写的事实核查，不调用外部模型。"""

import asyncio
import json

import pytest

from app.agents.interview_revision import FactCheck, run_interview_revision
from app.schemas.interview_review import InterviewAnswerRevisionCreate, InterviewAnswerRevisionResponse


class FakeModel:
    def __init__(self, draft, check):
        self.draft = draft
        self.check = check
        self.calls = []

    def with_structured_output(self, schema, *, method):
        assert method == "function_calling"
        model = self

        class Invocation:
            async def ainvoke(self, messages):
                model.calls.append((schema, messages))
                if schema is FactCheck:
                    if isinstance(model.check, Exception):
                        raise model.check
                    return model.check
                return model.draft

        return Invocation()


def make_input():
    return InterviewAnswerRevisionCreate(
        job_description="产品经理",
        interview_question="你做过什么？",
        original_answer="我做过访谈。",
        review_feedback="可以说明是否是一对一访谈、对象是否是目标用户、是否用于产品设计。",
        user_notes="请让回答更清晰。",
    )


def test_unsupported_details_fall_back_to_original_answer():
    claims = ["一对一访谈", "目标用户", "用于产品设计"]
    model = FakeModel(
        InterviewAnswerRevisionResponse(
            revised_answer="我通过一对一访谈目标用户，为产品设计提供依据。",
            revision_notes=["补充了细节"],
            facts_to_confirm=["访谈形式"],
        ),
        FactCheck(unsupported_claims=claims),
    )
    result = asyncio.run(run_interview_revision(make_input(), model))
    assert result.revised_answer == "我做过访谈。"
    assert result.facts_to_confirm == ["访谈形式", *claims]
    assert "补充了细节" not in result.revision_notes
    check_input = json.loads(model.calls[1][1][1].content)
    assert set(check_input) == {"original_answer", "user_notes", "candidate_answer"}


def test_supported_revision_is_preserved():
    draft = InterviewAnswerRevisionResponse(
        revised_answer="我曾经做过访谈。", revision_notes=["调整表述"], facts_to_confirm=[]
    )
    model = FakeModel(draft, FactCheck(unsupported_claims=[]))
    assert asyncio.run(run_interview_revision(make_input(), model)) == draft


def test_fact_check_failure_does_not_return_unchecked_draft():
    draft = InterviewAnswerRevisionResponse(
        revised_answer="未经检查的回答", revision_notes=[], facts_to_confirm=[]
    )
    with pytest.raises(RuntimeError, match="核查失败"):
        asyncio.run(run_interview_revision(make_input(), FakeModel(draft, RuntimeError("核查失败"))))
