"""Minimal local-only client for the read-only Xiaohongshu MCP server.

Never return internal platform access tokens or cookies to the browser or model.
"""
import asyncio
import json
from urllib.parse import urlsplit

import httpx

from app.core.exceptions import AppException

MCP_URL = "http://127.0.0.1:18060/mcp"
MAX_RESPONSE_BYTES = 4 * 1024 * 1024


class XiaohongshuUnavailable(AppException):
    message = "小红书只读服务暂不可用，请检查服务是否启动。"
    code = "XHS_UNAVAILABLE"
    status_code = 503


class XiaohongshuLoginRequired(AppException):
    message = "请先在页面完成小红书扫码登录或平台验证。"
    code = "XHS_LOGIN_REQUIRED"
    status_code = 409


def _message_from_response(content: bytes, content_type: str) -> dict:
    if len(content) > MAX_RESPONSE_BYTES:
        raise XiaohongshuUnavailable()
    try:
        if "text/event-stream" in content_type:
            events = [line[5:].strip() for line in content.decode("utf-8").splitlines() if line.startswith("data:")]
            messages = [json.loads(event) for event in events if event and event != "[DONE]"]
            return next((message for message in reversed(messages) if "result" in message or "error" in message), {})
        return json.loads(content)
    except (ValueError, UnicodeDecodeError, TypeError) as exc:
        raise XiaohongshuUnavailable() from exc


async def call_readonly_tool(name: str, arguments: dict | None = None) -> dict:
    if name not in {"check_login_status", "get_login_qrcode", "search_feeds", "get_feed_detail"}:
        raise ValueError("Unsupported tool")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(150, connect=3), trust_env=False) as client:
            async with client.stream("POST", MCP_URL, headers={"Accept": "application/json, text/event-stream"}, json={"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": arguments or {}}}) as response:
                response.raise_for_status()
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_RESPONSE_BYTES:
                        raise XiaohongshuUnavailable()
                payload = _message_from_response(bytes(body), response.headers.get("content-type", ""))
        if not isinstance(payload, dict):
            raise XiaohongshuUnavailable()
        result = payload.get("result", {})
        if not isinstance(result, dict):
            raise XiaohongshuUnavailable()
        structured = result.get("structuredContent", {})
        if not isinstance(structured, dict):
            raise XiaohongshuUnavailable()
        if result.get("isError") or not structured.get("ok"):
            code = (structured.get("error") or {}).get("code", "")
            if code in {"LOGIN_REQUIRED", "PLATFORM_VERIFICATION_REQUIRED"}:
                raise XiaohongshuLoginRequired()
            messages = {
                "OPERATION_TIMEOUT": "小红书页面加载超时，请稍后重试。",
                "SERVICE_BUSY": "小红书服务正在处理其他请求，请稍后重试。",
                "SERVICE_DEGRADED": "小红书浏览器正在恢复，请稍后重试。",
                "BROWSER_UNAVAILABLE": "小红书浏览器暂不可用，请稍后重试。",
                "SEARCH_FEEDS_FAILED": "小红书搜索暂时失败，请稍后重试。",
                "GET_FEED_DETAIL_FAILED": "小红书笔记暂时无法读取，请稍后重试。",
            }
            raise XiaohongshuUnavailable(message=messages.get(code, "小红书处理请求时发生错误，请稍后重试。"))
        return result
    except httpx.TimeoutException as exc:
        raise XiaohongshuUnavailable(message="连接小红书只读服务超时，请稍后重试。") from exc
    except httpx.HTTPError as exc:
        raise XiaohongshuUnavailable() from exc


def _data(result: dict) -> dict:
    value = result.get("structuredContent", {}).get("data")
    if not isinstance(value, dict):
        raise XiaohongshuUnavailable()
    return value


async def login_status() -> dict:
    data = _data(await call_readonly_tool("check_login_status"))
    return {"logged_in": bool(data.get("is_logged_in")), "ready": bool(data.get("ready")), "stage": str(data.get("stage") or "")[:80]}


async def login_qrcode() -> dict:
    result = await call_readonly_tool("get_login_qrcode")
    data = _data(result)
    images = [item for item in result.get("content", []) if isinstance(item, dict) and item.get("type") == "image" and item.get("mimeType") == "image/png"]
    image = images[0].get("data", "") if images else ""
    if not isinstance(image, str) or len(image) > 2 * 1024 * 1024:
        raise XiaohongshuUnavailable()
    return {"logged_in": bool(data.get("is_logged_in")), "stage": str(data.get("stage") or "")[:80], "image": image, "expires_at": str(data.get("expires_at") or "")[:80]}


async def refresh_login_qrcode() -> dict:
    """Restart only the ephemeral login QR session; keep stored cookies intact."""
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(150, connect=3), trust_env=False) as client:
            async with client.stream("POST", "http://127.0.0.1:18060/api/v1/login/session", json={"refresh": True}) as response:
                response.raise_for_status()
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_RESPONSE_BYTES:
                        raise XiaohongshuUnavailable()
        payload = json.loads(body)
        data = payload.get("data") if isinstance(payload, dict) and payload.get("success") else None
        if not isinstance(data, dict):
            raise XiaohongshuUnavailable()
        image = data.get("img") or ""
        if not isinstance(image, str) or len(image) > 2 * 1024 * 1024:
            raise XiaohongshuUnavailable()
        prefix = "data:image/png;base64,"
        if image and not image.startswith(prefix):
            raise XiaohongshuUnavailable()
        return {"logged_in": bool(data.get("is_logged_in")), "stage": str(data.get("stage") or "")[:80], "image": image.removeprefix(prefix), "expires_at": str(data.get("expires_at") or "")[:80]}
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        raise XiaohongshuUnavailable(message="无法刷新二维码，请稍后重试。") from exc


def _safe_source_url(value: object) -> str | None:
    if not isinstance(value, str) or len(value) > 2048:
        return None
    parsed = urlsplit(value)
    if parsed.scheme != "https" or parsed.hostname not in {"www.xiaohongshu.com", "xiaohongshu.com"} or parsed.username or parsed.password:
        return None
    # Platform access tokens never leave the MCP boundary.
    return f"https://{parsed.hostname}{parsed.path}"


async def search_xiaohongshu_sources(company: str, position: str, limit: int = 5) -> list[dict[str, str]]:
    # The search tool itself reports login/verification requirements. A separate
    # browser-based login check can time out before the search even starts.
    limit = max(1, min(limit, 20))
    result = _data(await call_readonly_tool("search_feeds", {"keyword": f"{company} {position} 面试", "limit": limit}))
    feeds = result.get("feeds", [])
    if not isinstance(feeds, list):
        raise XiaohongshuUnavailable()
    sources = []
    failed_details = 0
    seen = set()
    for feed in feeds[:limit]:
        if not isinstance(feed, dict):
            continue
        feed_id, token = feed.get("id"), feed.get("xsecToken")
        if not isinstance(feed_id, str) or not isinstance(token, str) or not feed_id or not token:
            continue
        try:
            async with asyncio.timeout(40):
                detail = _data(await call_readonly_tool("get_feed_detail", {"feed_id": feed_id, "xsec_token": token, "load_all_comments": False}))
        except TimeoutError as exc:
            if sources:
                break
            raise XiaohongshuUnavailable(message="读取小红书笔记超时，请稍后重试。") from exc
        except XiaohongshuLoginRequired:
            raise
        except XiaohongshuUnavailable:
            failed_details += 1
            continue
        detail_data = detail.get("data")
        if not isinstance(detail_data, dict):
            continue
        note = detail_data.get("note", {})
        if not isinstance(note, dict):
            continue
        url = _safe_source_url(note.get("sourceUrl") or feed.get("sourceUrl"))
        text = note.get("desc")
        if not url or url in seen or not isinstance(text, str) or not text.strip():
            continue
        seen.add(url)
        title = note.get("title")
        sources.append({"url": url, "title": str(title or "小红书笔记")[:300], "snippet": text.strip()[:1500]})
    if not sources and failed_details:
        raise XiaohongshuUnavailable(message="小红书笔记暂时无法读取，请稍后重试。")
    return sources
