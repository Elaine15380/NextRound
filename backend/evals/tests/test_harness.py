"""Synthetic tests only; no application or external services."""

import importlib.util
import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("evaluation_report", ROOT / "harness/report.py")
report = importlib.util.module_from_spec(spec)
spec.loader.exec_module(report)


class HarnessTests(unittest.TestCase):
    def test_timing_and_failed_run(self):
        run = {"started_at": "2026-01-01T00:00:00Z", "first_draft_at": "2026-01-01T00:00:20Z", "ended_at": "2026-01-01T00:01:00Z", "outcome": "completed", "intervals": [
            {"kind": "active", "start": "2026-01-01T00:00:00Z", "end": "2026-01-01T00:00:10Z"},
            {"kind": "waiting", "start": "2026-01-01T00:00:10Z", "end": "2026-01-01T00:00:20Z"},
            {"kind": "edit", "start": "2026-01-01T00:00:20Z", "end": "2026-01-01T00:00:50Z"},
            {"kind": "pause", "start": "2026-01-01T00:00:50Z", "end": "2026-01-01T00:01:00Z"},
        ]}
        result = report.metrics(run)
        self.assertEqual((result["completion_seconds"], result["active_human_seconds"], result["first_draft_seconds"], result["manual_edit_seconds"]), (50, 40, 20, 30))
        run["outcome"] = "failed"
        self.assertIsNone(report.metrics(run)["completion_seconds"])
        run["intervals"][1]["start"] = "2026-01-01T00:00:05Z"
        with self.assertRaises(ValueError):
            report.metrics(run)

    def test_grade_critical_error_and_change(self):
        rubric = json.loads((ROOT / "harness/rubric.json").read_text())
        scores = json.loads((ROOT / "harness/scores.template.json").read_text())
        results = report.generate([], scores, rubric)
        self.assertEqual(results[1]["factual_groundedness_change"], 1)
        self.assertEqual(results[1]["fact_preservation"], 1)
        scores[1]["critical_fact_errors"] = 1
        self.assertFalse(report.grade(scores[1], rubric)["passed"])
        self.assertIsNone(report.ratio({"numerator": 0, "denominator": 0}))

    def test_package_and_review_capture(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            snapshot = {"snapshot_id": "synthetic", "content_sha256": "test", "task_input": {"question": "合成问题"}, "retrievable_corpus": [{"type": "resume", "id": "1", "title": "简历", "text": "合成资料"}], "evaluation": {"secret": "评分参考"}}
            (root / "snapshot.json").write_text(json.dumps(snapshot), encoding="utf-8")
            subprocess.run([sys.executable, str(ROOT / "harness/baseline_package.py"), "--snapshot", str(root / "snapshot.json"), "--output", str(root / "package")], check=True)
            package = root / "package"
            self.assertEqual((package / "resume/0001.txt").read_text(), "合成资料")
            self.assertNotIn("评分参考", (package / "task.json").read_text())
            for name in ("human.md", "leak.md"):
                (root / name).write_text("pending", encoding="utf-8")
            (root / "case.json").write_text(json.dumps({"case_id": "synthetic", "snapshot_id": "synthetic"}))
            subprocess.run([sys.executable, str(ROOT / "harness/review_capture.py"), "--human-review", str(root / "human.md"), "--leakage-review", str(root / "leak.md"), "--case", str(root / "case.json"), "--output", str(root / "review.json")], check=True)
            capture = json.loads((root / "review.json").read_text())
            self.assertFalse(capture["ready_for_experiment"])
            self.assertEqual(capture["facts"], [])

    def test_review_only_accepts_explicit_separate_marker(self):
        spec = importlib.util.spec_from_file_location("review_capture", ROOT / "harness/review_capture.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        content = "### F01 测试\n用户核验：pending。请确认 / 修改 / 删除并补充依据。\n### F02 测试\n用户核验：确认\n"
        self.assertEqual([item["status"] for item in module.sections(content, "F")], ["pending", "confirmed"])

    def test_report_command_synthetic_two_arms_and_failure(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            base = {"case_id": "SYN-OPT-001", "started_at": "2026-01-01T00:00:00Z", "first_draft_at": "2026-01-01T00:00:10Z", "ended_at": "2026-01-01T00:00:20Z", "intervals": [{"kind": "active", "start": "2026-01-01T00:00:00Z", "end": "2026-01-01T00:00:20Z"}]}
            runs = [{**base, "run_id": "a", "arm": "A", "outcome": "completed"}, {**base, "run_id": "b", "arm": "B", "outcome": "completed"}, {**base, "run_id": "failed", "arm": "B", "outcome": "failed"}]
            (root / "runs.json").write_text(json.dumps(runs), encoding="utf-8")
            rubric = ROOT / "harness/rubric.json"
            digest = hashlib.sha256(rubric.read_bytes()).hexdigest()
            command = [sys.executable, str(ROOT / "harness/report.py"), "--runs", str(root / "runs.json"), "--scores", str(ROOT / "harness/scores.template.json"), "--rubric", str(rubric), "--rubric-sha256", digest, "--output-prefix", str(root / "report")]
            subprocess.run(command, check=True, capture_output=True)
            self.assertIn("failed", (root / "report.csv").read_text(encoding="utf-8-sig"))
            self.assertIn(digest, (root / "report.md").read_text())
            command[command.index("--rubric-sha256") + 1] = "wrong"
            self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)
