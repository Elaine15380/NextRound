"""Local MCP integration tests; no account, external network, or model calls."""
import json
import unittest
import httpx
from unittest.mock import AsyncMock, patch

from app.services.xiaohongshu_search import (
    XiaohongshuLoginRequired, XiaohongshuUnavailable, _message_from_response, _safe_source_url,
    call_readonly_tool, login_qrcode, refresh_login_qrcode, search_xiaohongshu_sources,
)


def result(data, content=None):
    return {"structuredContent": {"ok": True, "data": data}, "content": content or []}


class XiaohongshuSearchTest(unittest.IsolatedAsyncioTestCase):
    async def test_platform_timeout_has_accurate_safe_message(self):
        def handle(request):
            return httpx.Response(200, json={"result": {"isError": True, "structuredContent": {"ok": False, "error": {"code": "OPERATION_TIMEOUT", "details": "secret-token"}}}})
        real_client = httpx.AsyncClient
        with patch("app.services.xiaohongshu_search.httpx.AsyncClient", side_effect=lambda **kwargs: real_client(transport=httpx.MockTransport(handle), **kwargs)):
            with self.assertRaises(XiaohongshuUnavailable) as error:
                await call_readonly_tool("search_feeds")
        self.assertIn("超时", error.exception.message)
        self.assertNotIn("secret-token", error.exception.message)

    async def test_search_returns_only_verified_public_content_without_tokens(self):
        async def call(name, args=None):
            if name == "check_login_status": return result({"is_logged_in": True, "ready": True})
            if name == "search_feeds":
                self.assertEqual(args["limit"], 5)
                return result({"feeds": [{"id": "note1", "xsecToken": "secret-token", "sourceUrl": "https://www.xiaohongshu.com/explore/note1?xsec_token=secret-token"}]})
            self.assertEqual(name, "get_feed_detail")
            return result({"data": {"note": {"sourceUrl": "https://www.xiaohongshu.com/explore/note1?xsec_token=secret-token", "title": "面经", "desc": "面试官问：如何做需求分析？"}}})
        with patch("app.services.xiaohongshu_search.call_readonly_tool", side_effect=call):
            sources = await search_xiaohongshu_sources("公司", "岗位", 5)
        self.assertEqual(sources, [{"url": "https://www.xiaohongshu.com/explore/note1", "title": "面经", "snippet": "面试官问：如何做需求分析？"}])
        self.assertNotIn("secret-token", json.dumps(sources))
        self.assertIsNone(_safe_source_url("https://xiaohongshu.com.evil.invalid/a"))

    async def test_login_required_does_not_start_search(self):
        with patch("app.services.xiaohongshu_search.call_readonly_tool", new=AsyncMock(side_effect=XiaohongshuLoginRequired())) as call:
            with self.assertRaises(XiaohongshuLoginRequired):
                await search_xiaohongshu_sources("公司", "岗位")
            self.assertEqual(call.await_count, 1)
            self.assertEqual(call.await_args.args[0], "search_feeds")

    async def test_detail_timeout_stops_instead_of_waiting_for_all_notes(self):
        async def call(name, args=None):
            if name == "check_login_status": return result({"is_logged_in": True, "ready": True})
            if name == "search_feeds": return result({"feeds": [{"id": "1", "xsecToken": "token"}, {"id": "2", "xsecToken": "token"}]})
            raise TimeoutError()
        with patch("app.services.xiaohongshu_search.call_readonly_tool", side_effect=call) as mock:
            with self.assertRaises(XiaohongshuUnavailable) as error:
                await search_xiaohongshu_sources("公司", "岗位", 2)
        self.assertIn("超时", error.exception.message)
        self.assertEqual(mock.await_count, 2)

    async def test_qr_only_exposes_safe_fields(self):
        with patch("app.services.xiaohongshu_search.call_readonly_tool", new=AsyncMock(return_value=result({"stage": "login_qrcode", "is_logged_in": False, "secret": "never-return"}, [{"type": "image", "mimeType": "image/png", "data": "aGVsbG8="}]))):
            data = await login_qrcode()
        self.assertEqual(data["image"], "aGVsbG8=")
        self.assertNotIn("secret", data)

    async def test_refresh_requests_fresh_qr_without_exposing_extra_fields(self):
        def handle(request):
            self.assertEqual(request.url.path, "/api/v1/login/session")
            self.assertEqual(json.loads(request.content), {"refresh": True})
            return httpx.Response(200, json={"success": True, "data": {"is_logged_in": False, "stage": "login_qrcode", "img": "data:image/png;base64,aGVsbG8=", "secret": "do-not-expose"}})
        real_client = httpx.AsyncClient
        transport = httpx.MockTransport(handle)
        with patch("app.services.xiaohongshu_search.httpx.AsyncClient", side_effect=lambda **kwargs: real_client(transport=transport, **kwargs)):
            data = await refresh_login_qrcode()
        self.assertEqual(data["image"], "aGVsbG8=")
        self.assertNotIn("secret", data)

    def test_streamable_http_sse(self):
        message = _message_from_response(b'event: message\ndata: {"result":{"structuredContent":{"ok":true}}}\n\n', 'text/event-stream')
        self.assertTrue(message["result"]["structuredContent"]["ok"])


if __name__ == "__main__":
    unittest.main()
