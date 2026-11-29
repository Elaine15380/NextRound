"""Search engine clues without external network or model calls."""
import json
import unittest
from unittest.mock import patch

from app.services.interview_search import search_interview_sources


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
        with patch.dict("os.environ", {"INTERVIEW_SEARCH_URL": "http://search.local/search"}), patch("app.services.interview_search.httpx.AsyncClient", Client):
            results = await search_interview_sources("公司", "岗位", limit=20)
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][1], "http://search.local/search")
        self.assertNotIn("site:", calls[0][2]["q"])
        self.assertEqual([item["title"] for item in results], ["笔记", "其他"])


if __name__ == "__main__":
    unittest.main()
