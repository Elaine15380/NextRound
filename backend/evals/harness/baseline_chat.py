"""Local-only baseline chat; live model access requires an explicit future opt-in."""

import argparse
import base64
import binascii
import json
import os
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_BYTES = 8 * 1024 * 1024
MODEL = "deepseek-flash"
TEMPERATURE = 0.7


def generate(messages, *, live=False, api_key=""):
    if not isinstance(messages, list) or not 1 <= len(messages) <= 100:
        raise ValueError("消息数量无效")
    for item in messages:
        if not isinstance(item, dict) or set(item) != {"role", "content"} or item["role"] not in ("user", "assistant"):
            raise ValueError("消息格式无效")
        content = item["content"]
        if isinstance(content, str):
            continue
        if item["role"] != "user" or not isinstance(content, list) or not 1 <= len(content) <= 6:
            raise ValueError("消息内容无效")
        for part in content:
            if not isinstance(part, dict):
                raise ValueError("消息内容无效")
            if set(part) == {"type", "text"} and part["type"] == "text" and isinstance(part["text"], str):
                continue
            if set(part) != {"type", "image_url"} or part["type"] != "image_url" or not isinstance(part["image_url"], dict) or set(part["image_url"]) != {"url"}:
                raise ValueError("图片格式无效")
            url = part["image_url"]["url"]
            if not isinstance(url, str) or not any(url.startswith(f"data:image/{kind};base64,") for kind in ("jpeg", "png", "gif", "webp")):
                raise ValueError("仅支持本地图片")
            try:
                base64.b64decode(url.split(",", 1)[1], validate=True)
            except (ValueError, binascii.Error):
                raise ValueError("图片编码无效") from None
    if not live:
        return "【模拟回复】这是离线测试，未调用模型。"
    if not api_key:
        raise ValueError("未配置评测用 API Key")
    payload = {"model": MODEL, "temperature": TEMPERATURE, "thinking": {"type": "disabled"}, "messages": messages, "stream": False}
    request = urllib.request.Request("https://api.deepseek.com/chat/completions", json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + api_key})
    with urllib.request.urlopen(request, timeout=60) as response:
        result = json.load(response)
    return result["choices"][0]["message"]["content"]


class Handler(BaseHTTPRequestHandler):
    live = False

    def log_message(self, *args):
        pass

    def send(self, status, content, content_type):
        body = content.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path != "/":
            return self.send(404, "Not found", "text/plain")
        self.send(200, Path(__file__).with_name("baseline_chat.html").read_text(encoding="utf-8"), "text/html; charset=utf-8")

    def do_POST(self):
        if self.path != "/chat" or self.headers.get("Content-Type", "").split(";")[0] != "application/json":
            return self.send(400, "Bad request", "text/plain")
        origin = self.headers.get("Origin")
        allowed = f"http://127.0.0.1:{self.server.server_port}"
        if origin and origin != allowed:
            return self.send(403, "Forbidden", "text/plain")
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 1 <= length <= MAX_BYTES:
                raise ValueError("请求长度无效")
            request = json.loads(self.rfile.read(length))
            if not isinstance(request, dict) or set(request) != {"messages"}:
                raise ValueError("请求格式无效")
            output = generate(request["messages"], live=self.live, api_key=os.getenv("EVAL_BASELINE_DEEPSEEK_KEY", ""))
            return self.send(200, json.dumps({"content": output, "mode": "live" if self.live else "mock"}, ensure_ascii=False), "application/json; charset=utf-8")
        except (ValueError, KeyError, TypeError, IndexError, json.JSONDecodeError, urllib.error.URLError):
            return self.send(400, json.dumps({"error": "请求失败，请检查配置和输入。"}, ensure_ascii=False), "application/json; charset=utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--enable-live", action="store_true", help="仅在用户之后明确授权真实调用时启用")
    args = parser.parse_args()
    Handler.live = args.enable_live
    print(f"Baseline 本机地址 http://127.0.0.1:{args.port}；模式：{'真实模型' if args.enable_live else '模拟'}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
