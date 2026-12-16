"""Capture review text and unresolved fields without inferring user approval."""

import argparse
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path


def sections(text, prefix):
    pattern = re.compile(r"^### (" + prefix + r"\d+)\s+([^\n]+)\n(.*?)(?=^### |^## |\Z)", re.M | re.S)
    results = []
    for match in pattern.finditer(text):
        body = match.group(3).strip()
        marker = re.search(r"^用户(?:核验|确认)：\s*(确认|修改|删除|无法确认)\s*$", body, re.M)
        status = {"确认": "confirmed", "修改": "modified", "删除": "rejected", "无法确认": "unknown"}.get(marker.group(1) if marker else "", "pending")
        results.append({"id": match.group(1), "title": match.group(2), "status": status, "review_text": body})
    return results


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--human-review", type=Path, required=True)
    parser.add_argument("--leakage-review", type=Path, required=True)
    parser.add_argument("--case", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    human, leakage = (p.read_text(encoding="utf-8") for p in (args.human_review, args.leakage_review))
    case = json.loads(args.case.read_text(encoding="utf-8"))
    result = {"case_id": case["case_id"], "snapshot_id": case["snapshot_id"],
              "captured_at": datetime.now(timezone.utc).isoformat(),
              "documents": {"human_review": {"sha256": hashlib.sha256(human.encode()).hexdigest(), "text": human},
                            "leakage_review": {"sha256": hashlib.sha256(leakage.encode()).hexdigest(), "text": leakage}},
              "review_status": "pending_manual_structuring", "ready_for_experiment": False,
              "facts": sections(human, "F"), "issues": sections(human, "I"), "coverage": [], "constraints": [], "knowledge_decisions": [],
              "note": "仅识别单独一行的用户核验：确认/修改/删除/无法确认；其余均为 pending。人工仍需结构化覆盖、边界及知识范围，复核后才能用于实验。"}
    with args.output.open("x", encoding="utf-8") as file:
        json.dump(result, file, ensure_ascii=False, indent=2)
        file.write("\n")


if __name__ == "__main__":
    main()
