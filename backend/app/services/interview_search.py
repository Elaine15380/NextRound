"""Search provider integration for public interview experience snippets."""

import os
import json
from urllib.parse import urlsplit

import httpx

from app.core.exceptions import AppException


class SearchUnavailable(AppException):
    message = "面经检索服务尚未配置或暂时不可用"
    code = "INTERVIEW_SEARCH_UNAVAILABLE"
    status_code = 503


async def search_interview_sources(company: str, position: str, *, limit: int = 10) -> list[dict[str, str]]:
    """Query the configured SearXNG JSON endpoint; no personal facts or JD are sent."""
    endpoint = (
        os.getenv("INTERVIEW_SEARCH_URL", "").strip()
        or os.getenv("INTERVIEW_SEARCH_DEFAULT_URL", "").strip()
    )
    if not endpoint:
        raise SearchUnavailable()
    parsed_endpoint = urlsplit(endpoint)
    if parsed_endpoint.scheme not in ("http", "https") or not parsed_endpoint.hostname or parsed_endpoint.username or parsed_endpoint.password:
        raise SearchUnavailable()
    try:
        async with httpx.AsyncClient(timeout=12, follow_redirects=False, trust_env=False) as client:
            query = f"{company} {position} 面试 经验 问题"
            async with client.stream("GET", endpoint, params={"q": query, "format": "json"}) as response:
                response.raise_for_status()
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > 1024 * 1024:
                        raise ValueError("search response too large")
                payload = json.loads(body)
        results = payload.get("results", [])
        if not isinstance(results, list):
            raise ValueError("invalid search response")
        if not results and payload.get("unresponsive_engines"):
            raise SearchUnavailable(message="上游搜索引擎暂未能返回面经线索，请稍后重试。")
        unique = set()
        sources = []
        for item in results[:100]:
            if not isinstance(item, dict):
                continue
            url = item.get("url")
            if not isinstance(url, str) or len(url) > 2048:
                continue
            parsed = urlsplit(url)
            if parsed.scheme not in ("https", "http") or not parsed.hostname or parsed.username or parsed.password or url in unique:
                continue
            unique.add(url)
            title, snippet = item.get("title"), item.get("content")
            sources.append({"url": url, "title": str(title or "")[:300], "snippet": str(snippet or "")[:1500]})
            if len(sources) >= max(1, min(limit, 20)):
                break
        return sources
    except (httpx.HTTPError, ValueError, TypeError, AttributeError) as exc:
        raise SearchUnavailable() from exc
