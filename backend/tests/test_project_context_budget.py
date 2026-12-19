"""Budget behavior is tested with synthetic text and no model calls."""
import unittest
from unittest.mock import patch

from app.core.exceptions import BadRequestError
from app.services.interview_context_budget import project_context_budget


class ProjectContextBudgetTest(unittest.TestCase):
    def test_reserves_capacity_without_setting_output_parameter(self):
        with patch.dict("os.environ", {"NEXTROUND_CONTEXT_WINDOW": "10000", "NEXTROUND_OUTPUT_RESERVE": "3000"}):
            result = project_context_budget(model="deepseek-flash", system_prompt="system", history=[], prompt="question", tools=[])
        self.assertGreater(result["evidence_budget"], 0)
        self.assertEqual(result["output_reserve"], 3000)
        self.assertEqual(result["count_method"], "estimated_json_ascii_bytes")

    def test_rejects_input_that_cannot_fit(self):
        with patch.dict("os.environ", {"NEXTROUND_CONTEXT_WINDOW": "100", "NEXTROUND_OUTPUT_RESERVE": "90"}):
            with self.assertRaises(BadRequestError):
                project_context_budget(model="deepseek-flash", system_prompt="system", history=[], prompt="question", tools=[])

    def test_unknown_model_requires_explicit_limits(self):
        with patch.dict("os.environ", {}, clear=True):
            with self.assertRaises(BadRequestError):
                project_context_budget(model="unknown", system_prompt="system", history=[], prompt="question", tools=[])
