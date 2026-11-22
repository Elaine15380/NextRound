"""The review chat uses the configured DeepSeek endpoint without a network call."""
import unittest
from unittest.mock import MagicMock, patch

from app.agents.langgraph_assistant import LangGraphAssistant


class ReviewChatModelTest(unittest.TestCase):
    def test_deepseek_review_chat_configuration(self):
        model = MagicMock()
        with patch.dict("os.environ", {"DEEPSEEK_API_KEY": "mock-key"}), patch("app.agents.langgraph_assistant.ChatOpenAI", return_value=model) as factory:
            LangGraphAssistant(model_name="deepseek-flash")
        self.assertEqual(factory.call_args.kwargs["base_url"], "https://api.deepseek.com")
        self.assertEqual(factory.call_args.kwargs["model"], "deepseek-flash")
        model.bind_tools.assert_called_once()
