"""Search and source summarization tests use only fake network and model."""

import asyncio
import json

import httpx
import pytest

from app.agents.interview_sources import SourceEvidence, SourcedQuestion, SourcedQuestions, summarize_sources
from app.services.interview_search import SearchUnavailable, search_interview_sources


def test_search_only_sends_company_and_position(monkeypatch):
    import app.services.interview_search as search

    async def handler(request):
        assert request.url.params["q"] == "示例公司 产品经理 面试 经验 问题"
        return httpx.Response(200, json={"results": [
            {"url": "https://example.com/a", "title": "面经", "content": "如何做需求分析？"},
            {"url": "https://example.com/a", "title": "重复"},
            {"url": "javascript:alert(1)", "title": "非法"},
        ]})

    original = httpx.AsyncClient
    monkeypatch.setenv("INTERVIEW_SEARCH_URL", "https://search.example/search")
    monkeypatch.setattr(search.httpx, "AsyncClient", lambda **kwargs: original(transport=httpx.MockTransport(handler), **kwargs))
    result = asyncio.run(search_interview_sources("示例公司", "产品经理"))
    assert len(result) == 1 and result[0]["url"] == "https://example.com/a"


def test_unconfigured_search_is_explicit(monkeypatch):
    monkeypatch.delenv("INTERVIEW_SEARCH_URL", raising=False)
    with pytest.raises(SearchUnavailable):
        asyncio.run(search_interview_sources("公司", "岗位"))


def test_summary_filters_invalid_references():
    class FakeModel:
        def with_structured_output(self, schema, *, method):
            return self

        async def ainvoke(self, messages):
            assert len(json.loads(messages[1].content)["sources"]) == 1
            return SourcedQuestions(questions=[SourcedQuestion(question="介绍经历", evidence=[SourceEvidence(source_index=0, quote="介绍经历"), SourceEvidence(source_index=0, quote="介绍经历"), SourceEvidence(source_index=12, quote="介绍经历"), SourceEvidence(source_index=0, quote="不存在")])])

    result = asyncio.run(summarize_sources(FakeModel(), [{"url": "https://example.com", "title": "面经", "snippet": "介绍经历"}]))
    assert len(result.questions[0].evidence) == 1
    assert result.questions[0].matching_source_count == 1


def test_matching_count_uses_distinct_verified_source_urls():
    class FakeModel:
        def with_structured_output(self, schema, *, method):
            return self

        async def ainvoke(self, messages):
            return SourcedQuestions(questions=[SourcedQuestion(question="请介绍经历", evidence=[
                SourceEvidence(source_index=0, quote="介绍经历"),
                SourceEvidence(source_index=1, quote="介绍经历"),
                SourceEvidence(source_index=2, quote="介绍经历"),
            ])])

    sources = [
        {"url": "https://a.example/1?utm_source=feed#section", "title": "", "snippet": "请介绍经历"},
        {"url": "https://a.example/1", "title": "", "snippet": "请介绍经历"},
        {"url": "https://b.example/2", "title": "", "snippet": "请介绍经历"},
    ]
    result = asyncio.run(summarize_sources(FakeModel(), sources))
    assert result.questions[0].matching_source_count == 2
