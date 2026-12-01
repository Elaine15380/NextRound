"""Mock-only tests for the restricted Feishu CLI integration."""
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from app.core.exceptions import AuthorizationError
from app.services import feishu_cli


class FeishuCliTest(unittest.IsolatedAsyncioTestCase):
    async def test_search_and_read_mapping(self):
        result = {"results": [{"title_highlighted": "<h>项目</h>复盘", "result_meta": {"url": "https://example.feishu.cn/docx/Abc123#anchor"}}, {"title": "其他", "result_meta": {"url": "https://evil.example/docx/Abc123"}}], "has_more": True, "page_token": "next"}
        with patch.object(feishu_cli, "_run", new=AsyncMock(return_value=result)) as run:
            self.assertEqual(await feishu_cli.search_documents("项目"), {"documents": [{"url": "https://example.feishu.cn/docx/Abc123", "title": "项目复盘"}], "next_page": "next"})
            run.assert_awaited_once_with("search", "项目", "")
        with patch.object(feishu_cli, "_run", new=AsyncMock(return_value={"document": {"content": "项目正文"}})):
            self.assertEqual(await feishu_cli.read_document("https://example.feishu.cn/docx/Abc123"), "项目正文")

    async def test_rejects_untrusted_urls_and_write_operations(self):
        self.assertFalse(feishu_cli.valid_document_url("https://evil.example/docx/Abc123"))
        self.assertFalse(feishu_cli.valid_document_url("https://example.feishu.cn.evil.example/docx/Abc123"))
        self.assertFalse(feishu_cli.valid_document_url("https://example.feishu.cn/docx/Abc123?x=1"))
        with self.assertRaises(feishu_cli.FeishuError):
            await feishu_cli._run("delete", "anything")

    async def test_read_uses_only_fixed_cli_command_without_shell(self):
        process = SimpleNamespace(returncode=0, communicate=AsyncMock(return_value=(b'{"ok":true,"data":{"document":{"content":"ok"}}}', b"")))
        with patch.object(feishu_cli.asyncio, "create_subprocess_exec", new=AsyncMock(return_value=process)) as launch:
            await feishu_cli._run("read", "https://example.feishu.cn/docx/Abc123")
        args = launch.await_args.args
        self.assertEqual(args[:3], (feishu_cli.CLI_PATH, "docs", "+fetch"))
        self.assertNotIn("--format", args)
        self.assertIn("--doc-format", args)

    async def test_owner_is_required(self):
        with patch.dict("os.environ", {"FEISHU_CLI_OWNER_EMAIL": "owner@example.test"}):
            feishu_cli.require_owner(SimpleNamespace(email="OWNER@example.test"))
            with self.assertRaises(AuthorizationError):
                feishu_cli.require_owner(SimpleNamespace(email="other@example.test"))

    async def test_changed_document_is_not_imported(self):
        from fastapi import HTTPException
        from app.api.routes.v1.interview_library import FeishuImport, import_feishu
        db = SimpleNamespace(add=unittest.mock.Mock())
        request = FeishuImport(url="https://example.feishu.cn/docx/Abc123", title="资料", content_hash="0" * 64)
        with patch.dict("os.environ", {"FEISHU_CLI_OWNER_EMAIL": "owner@example.test"}), patch.object(feishu_cli, "read_document", new=AsyncMock(return_value="已更改")):
            with self.assertRaises(HTTPException) as error:
                await import_feishu(request, SimpleNamespace(email="owner@example.test"), db)
        self.assertEqual(error.exception.status_code, 409)
        db.add.assert_not_called()
