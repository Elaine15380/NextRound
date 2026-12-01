"""Narrow read-only wrapper around the official Feishu CLI."""
import asyncio
import json
import os
import re
from urllib.parse import urlsplit, urlunsplit

from app.core.exceptions import AppException, AuthorizationError

CLI_PATH = "/opt/nextround/lark-cli"
MAX_OUTPUT = 4 * 1024 * 1024


class FeishuError(AppException):
    message = "飞书连接暂不可用，请检查授权后重试。"
    code = "FEISHU_UNAVAILABLE"
    status_code = 502


def require_owner(user):
    owner = os.environ.get("FEISHU_CLI_OWNER_EMAIL", "").strip().casefold()
    if not owner:
        raise FeishuError(message="尚未配置飞书连接的 NextRound 登录邮箱。")
    if str(getattr(user, "email", "")).strip().casefold() != owner:
        raise AuthorizationError(message="当前账号未获授权使用飞书。")


def valid_document_url(url: str) -> bool:
    try:
        parsed = urlsplit(url)
        host = (parsed.hostname or "").lower()
        return (parsed.scheme == "https" and not parsed.username and not parsed.password and parsed.port in (None, 443)
                and (host.endswith(".feishu.cn") or host.endswith(".larksuite.com"))
                and not parsed.query and not parsed.fragment
                and bool(re.fullmatch(r"/(?:docx|wiki)/[A-Za-z0-9]+/?", parsed.path)))
    except ValueError:
        return False


async def _run(operation: str, value: str, page_token: str = "") -> dict:
    # No shell and no caller-controlled command names or flags.
    if operation == "search":
        args = ["drive", "+search", "--as", "user", "--query", value, "--page-size", "20", "--format", "json"]
        if page_token:
            args += ["--page-token", page_token]
    elif operation == "read" and valid_document_url(value):
        args = ["docs", "+fetch", "--as", "user", "--doc", value, "--doc-format", "markdown"]
    else:
        raise FeishuError(message="不支持此飞书操作或文档链接。")
    try:
        process = await asyncio.create_subprocess_exec(CLI_PATH, *args, stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
        try:
            stdout, stderr = await asyncio.wait_for(process.communicate(), 45)
        except (asyncio.TimeoutError, asyncio.CancelledError):
            process.kill()
            await process.communicate()
            raise
        if len(stdout) > MAX_OUTPUT or len(stderr) > MAX_OUTPUT:
            raise FeishuError(message="飞书返回的内容过大，请缩小范围。")
        if process.returncode:
            raise FeishuError(message="飞书请求失败，请检查连接、登录状态及文档读取权限。")
        result = json.loads(stdout)
        if not isinstance(result, dict) or result.get("ok") is not True or not isinstance(result.get("data"), dict):
            raise FeishuError(message="飞书返回的数据格式暂不支持。")
        return result["data"]
    except FileNotFoundError as exc:
        raise FeishuError(message="飞书 CLI 尚未安装或未连接到后端。") from exc
    except asyncio.TimeoutError as exc:
        raise FeishuError(message="连接飞书超时，请稍后重试。") from exc
    except (OSError, json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise FeishuError() from exc


async def search_documents(query: str, page_token: str = ""):
    data = await _run("search", query, page_token)
    items = data.get("results")
    if not isinstance(items, list):
        raise FeishuError(message="飞书搜索结果格式暂不支持。")
    documents = []
    for item in items:
        if not isinstance(item, dict):
            continue
        meta = item.get("result_meta")
        url = meta.get("url") if isinstance(meta, dict) else None
        if isinstance(url, str):
            # Search links may contain an anchor or tracking parameters; import the full document.
            parsed = urlsplit(url)
            url = urlunsplit((parsed.scheme, parsed.netloc, parsed.path, "", ""))
        highlighted = item.get("title_highlighted")
        title = item.get("title") or (re.sub(r"</?(?:h|hb|b)>", "", highlighted) if isinstance(highlighted, str) else "")
        if isinstance(url, str) and valid_document_url(url) and isinstance(title, str) and title.strip():
            documents.append({"url": url, "title": title[:200]})
    next_page = data.get("page_token")
    return {"documents": documents, "next_page": next_page if data.get("has_more") and isinstance(next_page, str) else ""}


async def read_document(url: str):
    data = await _run("read", url)
    document = data.get("document")
    content = document.get("content") if isinstance(document, dict) else None
    if not isinstance(content, str) or not content.strip():
        raise FeishuError(message="飞书文档没有可读取的文字。")
    if len(content) > 30000:
        raise FeishuError(message="文档超过 30000 字，请拆分后导入。")
    return content
