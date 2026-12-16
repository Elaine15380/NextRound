"""Offline validation using only synthetic examples."""

import json
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPOSITORY = ROOT.parents[1]


class TemplateTests(unittest.TestCase):
    def test_templates_are_valid_and_references_are_separate(self):
        files = sorted((ROOT / "datasets").glob("*.json"))
        self.assertGreaterEqual(len(files), 7)
        for path in files:
            with self.subTest(path=path.name):
                json.loads(path.read_text(encoding="utf-8"))
        case = json.loads((ROOT / "datasets/answer_generation_case.template.json").read_text(encoding="utf-8"))
        self.assertEqual(set(case["input"]), {"jd", "resume", "project_materials", "interview_question", "output_requirements"})
        self.assertIn("ground_truth", case["evaluation"])
        self.assertNotIn("evaluation", case["input"])
        self.assertFalse(case["initial_state"]["existing_answer_for_question"])
        optimization = json.loads((ROOT / "datasets/answer_optimization_case.template.json").read_text(encoding="utf-8"))
        self.assertEqual(optimization["task_type"], "answer_optimization")
        self.assertTrue(optimization["input"]["original_answer"].strip())
        self.assertNotIn("original_answer", case["input"])

    def test_private_paths_are_ignored_and_untracked(self):
        paths = ["backend/evals/private/cases/check.json", "backend/evals/private/fixtures/check.docx", "backend/evals/private/runs/check.json"]
        ignored = subprocess.run(["git", "check-ignore", *paths], cwd=REPOSITORY, capture_output=True, text=True, check=True)
        self.assertEqual(set(ignored.stdout.splitlines()), set(paths))
        tracked = subprocess.run(["git", "ls-files", "backend/evals/private"], cwd=REPOSITORY, capture_output=True, text=True, check=True)
        self.assertEqual(tracked.stdout, "")


if __name__ == "__main__":
    unittest.main()
