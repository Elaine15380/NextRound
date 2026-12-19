"""The chat default uses the same P1 instructions for every task."""

import unittest
from unittest.mock import patch

from app.agents.interview_optimization_prompts import P1_SYSTEM
from app.agents.langgraph_assistant import LangGraphAssistant


class GlobalInterviewPromptTest(unittest.TestCase):
    @patch.object(LangGraphAssistant, "_create_model", return_value=object())
    def test_default_and_explicit_prompt(self, _model):
        self.assertEqual(LangGraphAssistant().system_prompt, P1_SYSTEM)
        self.assertEqual(LangGraphAssistant(system_prompt="custom").system_prompt, "custom")
