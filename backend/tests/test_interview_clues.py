"""Search engine clues without external network or model calls."""
import json
import unittest
from unittest.mock import patch

import httpx

from app.services.interview_search import SearchUnavailable, search_interview_sources


class ClueTests(unittest.IsolatedAsyncioTestCase):
    async def test_search_queries_only_the_search_engine(self):
        calls = []
        class Response:
            async def __aenter__(self): return self
            async def __aexit__(self, *args): pass
            def raise_for_status(self): pass
            async def aiter_bytes(self):
                yield json.dumps({"results": [{"url": "https://www.xiaohongshu.com/explore/1", "title": "笔记", "content": "摘要"}, {"url": "https://other.example/test", "title": "其他"}]}).encode()
        class Client:
            def __init__(self, **kwargs): pass
            async def __aenter__(self): return self
            async def __aexit__(self, *args): pass
            def stream(self, method, endpoint, *, params):
                calls.append((method, endpoint, params))
                return Response()
        with patch.dict("os.environ", {
            "INTERVIEW_SEARCH_URL": "http://search.local/search",
            "INTERVIEW_SEARCH_DEFAULT_URL": "http://interview-search:8080/search",
        }), patch("app.services.interview_search.httpx.AsyncClient", Client):
            results = await search_interview_sources("公司", "岗位", limit=20)
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][1], "http://search.local/search")
        self.assertNotIn("site:", calls[0][2]["q"])
        self.assertEqual([item["title"] for item in results], ["笔记", "其他"])

    async def test_default_endpoint_distinguishes_empty_results_from_upstream_failure(self):
        payload = {"results": [], "unresponsive_engines": []}

        def respond(request: httpx.Request) -> httpx.Response:
            self.assertEqual(request.url.host, "interview-search")
            self.assertEqual(request.url.path, "/search")
            return httpx.Response(200, json=payload)

        async_client = httpx.AsyncClient
        with patch.dict("os.environ", {
            "INTERVIEW_SEARCH_URL": "",
            "INTERVIEW_SEARCH_DEFAULT_URL": "http://interview-search:8080/search",
        }), patch(
            "app.services.interview_search.httpx.AsyncClient",
            side_effect=lambda **kwargs: async_client(transport=httpx.MockTransport(respond), **kwargs),
        ):
            self.assertEqual(await search_interview_sources("公司", "岗位"), [])

            payload["unresponsive_engines"] = [["yahoo", "timeout"]]
            with self.assertRaisesRegex(SearchUnavailable, "上游搜索引擎"):
                await search_interview_sources("公司", "岗位")


if __name__ == "__main__":
    unittest.main()
