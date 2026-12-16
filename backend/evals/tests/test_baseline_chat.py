"""Baseline chat is simulated offline and performs no network call."""

import importlib.util
import json
import unittest
from pathlib import Path
from unittest.mock import patch

path = Path(__file__).resolve().parents[1] / "harness/baseline_chat.py"
spec = importlib.util.spec_from_file_location("baseline_chat", path)
chat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chat)


class BaselineTests(unittest.TestCase):
    def test_live_request_configuration_without_network(self):
        messages = [{"role": "user", "content": "合成资料"}]
        class Response:
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False
            def read(self):
                return b'{"choices":[{"message":{"content":"mock"}}]}'
        with patch("urllib.request.urlopen", return_value=Response()) as request:
            self.assertEqual(chat.generate(messages, live=True, api_key="synthetic-key"), "mock")
        call = request.call_args
        payload = json.loads(call.args[0].data)
        self.assertEqual(payload, {"model": "deepseek-flash", "temperature": 0.7, "thinking": {"type": "disabled"}, "messages": messages, "stream": False})
        self.assertEqual(call.kwargs["timeout"], 60)

    def test_mock_multiturn_never_calls_network(self):
        messages = [{"role": "user", "content": "合成提问"}, {"role": "assistant", "content": "合成回复"}, {"role": "user", "content": "继续"}]
        with patch("urllib.request.urlopen", side_effect=AssertionError("unexpected external call")):
            self.assertIn("模拟回复", chat.generate(messages))

    def test_image_is_passed_to_mock_without_network(self):
        messages = [{"role": "user", "content": [{"type": "text", "text": "合成图片"}, {"type": "image_url", "image_url": {"url": "data:image/png;base64,aGVsbG8="}}]}]
        with patch("urllib.request.urlopen", side_effect=AssertionError("unexpected external call")):
            self.assertIn("模拟回复", chat.generate(messages))
        messages[0]["content"][1]["image_url"]["url"] = "https://example.com/image.png"
        with self.assertRaises(ValueError):
            chat.generate(messages)

    def test_forbids_system_and_unexpected_fields(self):
        with self.assertRaises(ValueError):
            chat.generate([{"role": "system", "content": "评分参考"}])
        with self.assertRaises(ValueError):
            chat.generate([{"role": "user", "content": "合成", "ground_truth": "不允许"}])


if __name__ == "__main__":
    unittest.main()
