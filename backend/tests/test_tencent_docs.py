"""Offline tests: official MCP is simulated and no real token is used."""
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import httpx

from app.services import tencent_docs


class TencentDocsTest(unittest.IsolatedAsyncioTestCase):
    async def test_read_only_mcp_flow_and_token_boundary(self):
        calls = []

        async def handler(request):
            body = json.loads(request.content)
            calls.append(body)
            self.assertEqual(request.headers["authorization"], "fake-token")
            if body["method"] == "initialize":
                return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": {"protocolVersion": "2025-03-26"}}, headers={"mcp-session-id": "session"})
            self.assertEqual(request.headers["mcp-session-id"], "session")
            if body["method"] == "notifications/initialized":
                return httpx.Response(202)
            name = body["params"]["name"]
            data = {"list": [{"file_id": "doc_1", "title": "项目复盘", "type": "doc"}], "is_over": True, "next": "2"} if name == "manage.search_file" else {"content": "项目正文"}
            payload = {"jsonrpc": "2.0", "id": 2, "result": {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}]}}
            return httpx.Response(200, text="event: message\ndata: " + json.dumps(payload, ensure_ascii=False) + "\n\n", headers={"content-type": "text/event-stream"})

        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        with patch.object(tencent_docs.httpx, "AsyncClient", return_value=client), patch.dict("os.environ", {"TENCENT_DOCS_TOKEN": "fake-token"}):
            result = await tencent_docs.search_documents("项目")
        self.assertEqual(result["documents"], [{"id": "doc_1", "title": "项目复盘", "type": "doc"}])
        self.assertEqual([call["params"]["name"] for call in calls if call["method"] == "tools/call"], ["manage.search_file"])
        self.assertEqual(calls[-1]["params"]["arguments"]["from"], 0)
        self.assertFalse(result["has_more"])
        with self.assertRaises(ValueError):
            await tencent_docs.call_readonly_tool("delete_space_node", {})

    async def test_read_content_and_handle_service_error(self):
        from unittest.mock import AsyncMock
        with patch.object(tencent_docs, "call_readonly_tool", new=AsyncMock(return_value={"content": "正文"})) as call:
            self.assertEqual(await tencent_docs.read_document("doc_1"), "正文")
            call.assert_awaited_once_with("get_content", {"file_id": "doc_1"})
        with self.assertRaises(tencent_docs.TencentDocsError):
            tencent_docs._tool_data({"structuredContent": {"error": "private remote error"}})

    async def test_document_length_boundary(self):
        from unittest.mock import AsyncMock
        with patch.object(tencent_docs, "call_readonly_tool", new=AsyncMock(return_value={"content": "字" * 30000})):
            self.assertEqual(len(await tencent_docs.read_document("doc_1")), 30000)
        with patch.object(tencent_docs, "call_readonly_tool", new=AsyncMock(return_value={"content": "字" * 30001})):
            with self.assertRaises(tencent_docs.TencentDocsError):
                await tencent_docs.read_document("doc_1")

    async def test_missing_token_never_contacts_server(self):
        with patch.dict("os.environ", {"TENCENT_DOCS_TOKEN": ""}):
            with self.assertRaises(tencent_docs.TencentDocsError) as error:
                await tencent_docs.search_documents("项目")
            self.assertEqual(error.exception.code, "TENCENT_DOCS_NOT_CONFIGURED")

    async def test_only_configured_user_can_use_token(self):
        from app.core.exceptions import AuthorizationError
        with patch.dict("os.environ", {"TENCENT_DOCS_OWNER_EMAIL": "owner@example.test"}):
            tencent_docs.require_owner(SimpleNamespace(email="OWNER@example.test"))
            with self.assertRaises(AuthorizationError):
                tencent_docs.require_owner(SimpleNamespace(email="other@example.test"))

    async def test_changed_document_cannot_be_imported_without_review(self):
        from unittest.mock import AsyncMock
        from fastapi import HTTPException
        from app.api.routes.v1.interview_library import TencentDocsImport, import_tencent_doc
        db = SimpleNamespace(add=unittest.mock.Mock())
        request = TencentDocsImport(file_id="doc_1", title="资料", content_hash="0" * 64)
        with patch.dict("os.environ", {"TENCENT_DOCS_OWNER_EMAIL": "owner@example.test"}), patch.object(tencent_docs, "read_document", new=AsyncMock(return_value="已更改内容")):
            with self.assertRaises(HTTPException) as error:
                await import_tencent_doc(request, SimpleNamespace(email="owner@example.test"), db)
        self.assertEqual(error.exception.status_code, 409)
        db.add.assert_not_called()
