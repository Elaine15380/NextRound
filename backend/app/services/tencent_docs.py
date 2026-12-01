"""Tencent Docs MCP client. Only explicit read-only tools may be invoked."""
import json
import os

import httpx

from app.core.exceptions import AppException

MCP_URL = "https://docs.qq.com/openapi/mcp"
ALLOWED_TOOLS = frozenset({"manage.search_file", "get_content"})
MAX_RESPONSE_BYTES = 4 * 1024 * 1024


class TencentDocsError(AppException):
    message = "腾讯文档服务暂不可用，请稍后重试。"
    code = "TENCENT_DOCS_ERROR"
    status_code = 502


def require_owner(user):
    """The deployment-level token is available only to the configured owner."""
    owner = os.environ.get("TENCENT_DOCS_OWNER_EMAIL", "").strip().casefold()
    if not owner:
        raise TencentDocsError(message="请先配置允许使用腾讯文档的 NextRound 登录邮箱。", code="TENCENT_DOCS_OWNER_NOT_CONFIGURED")
    if str(getattr(user, "email", "")).strip().casefold() != owner:
        from app.core.exceptions import AuthorizationError
        raise AuthorizationError(message="当前账号未获授权使用腾讯文档。")


def _decode(body: bytes, content_type: str):
    try:
        text = body.decode("utf-8")
        if "text/event-stream" in content_type:
            events = []
            for event in text.replace("\r\n", "\n").split("\n\n"):
                data = "\n".join(line[5:].lstrip() for line in event.splitlines() if line.startswith("data:"))
                if data:
                    events.append(json.loads(data))
            return next((event for event in reversed(events) if isinstance(event, dict) and "id" in event), None)
        return json.loads(text)
    except (UnicodeDecodeError, ValueError) as exc:
        raise TencentDocsError() from exc


def _tool_data(result):
    if not isinstance(result, dict) or result.get("isError"):
        raise TencentDocsError()
    value = result.get("structuredContent")
    if not isinstance(value, dict):
        blocks = result.get("content", [])
        text = "\n".join(block.get("text", "") for block in blocks if isinstance(block, dict) and block.get("type") == "text")
        try:
            value = json.loads(text)
        except (TypeError, ValueError) as exc:
            raise TencentDocsError(message="腾讯文档返回的内容格式暂不支持。") from exc
    if not isinstance(value, dict):
        raise TencentDocsError()
    if value.get("error") or value.get("code") in (400006, 400007, "400006", "400007"):
        raise TencentDocsError(message="腾讯文档请求失败，请检查授权和账号权限。")
    return value


async def call_readonly_tool(name: str, arguments: dict):
    if name not in ALLOWED_TOOLS:
        raise ValueError("Tencent Docs tool is not permitted")
    token = os.environ.get("TENCENT_DOCS_TOKEN", "").strip()
    if not token:
        raise TencentDocsError(message="尚未配置腾讯文档 Token，请在后端环境配置中填写。", code="TENCENT_DOCS_NOT_CONFIGURED")
    headers = {"Authorization": token, "Accept": "application/json, text/event-stream"}

    async def request(client, payload, session_id=None):
        request_headers = {**headers, **({"Mcp-Session-Id": session_id} if session_id else {})}
        async with client.stream("POST", MCP_URL, headers=request_headers, json=payload) as response:
            if response.status_code in (401, 403):
                raise TencentDocsError(message="腾讯文档授权失败，请检查 Token 和账号权限。")
            response.raise_for_status()
            body = bytearray()
            async for chunk in response.aiter_bytes():
                body.extend(chunk)
                if len(body) > MAX_RESPONSE_BYTES:
                    raise TencentDocsError(message="腾讯文档返回内容过大，无法读取。")
            if not body and response.status_code in (200, 202, 204):
                return None, response.headers.get("mcp-session-id")
            result = _decode(bytes(body), response.headers.get("content-type", ""))
            if not isinstance(result, dict) or result.get("error"):
                raise TencentDocsError()
            return result.get("result"), response.headers.get("mcp-session-id")

    try:
        async with httpx.AsyncClient(timeout=30, follow_redirects=False, trust_env=True) as client:
            init, session_id = await request(client, {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": {"name": "NextRound", "version": "1.0"}}})
            if not isinstance(init, dict):
                raise TencentDocsError()
            await request(client, {"jsonrpc": "2.0", "method": "notifications/initialized"}, session_id)
            result, _ = await request(client, {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": name, "arguments": arguments}}, session_id)
            return _tool_data(result)
    except httpx.TimeoutException as exc:
        raise TencentDocsError(message="连接腾讯文档超时，请稍后重试。") from exc
    except httpx.HTTPError as exc:
        raise TencentDocsError() from exc


async def search_documents(query: str, offset: int = 0):
    result = await call_readonly_tool("manage.search_file", {"search_key": query, "search_type": "title", "from": offset, "size": 20})
    if not isinstance(result.get("list"), list):
        raise TencentDocsError(message="腾讯文档搜索结果格式暂不支持。")
    documents = []
    for item in result["list"][:20]:
        if not isinstance(item, dict):
            continue
        identifier, title = item.get("file_id") or item.get("id"), item.get("title")
        if isinstance(identifier, str) and 0 < len(identifier) <= 255 and isinstance(title, str):
            documents.append({"id": identifier, "title": title[:255], "type": str(item.get("type", ""))[:50]})
    more = bool(result.get("has_more")) if "has_more" in result else result.get("is_over") is False
    next_value = result.get("next")
    next_offset = int(next_value) if str(next_value).isdigit() else offset + len(result["list"])
    if next_offset <= offset:
        more = False
    return {"documents": documents, "has_more": more, "next_offset": next_offset}


async def read_document(file_id: str):
    result = await call_readonly_tool("get_content", {"file_id": file_id})
    content = result.get("content")
    if not isinstance(content, str) or not content.strip():
        raise TencentDocsError(message="文档没有可读取的文字，或当前文档类型不支持。")
    if len(content) > 30000:
        raise TencentDocsError(message="文档超过 30000 字，请拆分后导入。")
    return content
