"""Offline, local-only calculation for manually recorded pilot runs."""

import argparse
import csv
import hashlib
import json
from datetime import datetime
from pathlib import Path


def instant(value):
    result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if result.tzinfo is None:
        raise ValueError("时间必须包含时区")
    return result.timestamp()


def metrics(run):
    start, end = instant(run["started_at"]), instant(run["ended_at"])
    first = instant(run["first_draft_at"]) if run.get("first_draft_at") else None
    if end < start or (first is not None and not start <= first <= end):
        raise ValueError("开始、首稿或结束时间顺序错误")
    totals = {"active": 0.0, "edit": 0.0, "waiting": 0.0, "pause": 0.0}
    previous = start
    for interval in run["intervals"]:
        a, b = instant(interval["start"]), instant(interval["end"])
        kind = interval["kind"]
        if kind not in totals or a < previous or b < a or b > end:
            raise ValueError("活动区间类型、顺序或范围错误")
        if kind == "edit" and (first is None or a < first):
            raise ValueError("编辑回答区间必须位于首稿之后")
        totals[kind] += b - a
        previous = b
    return {"completion_seconds": round(end-start-totals["pause"], 2) if run["outcome"] == "completed" else None,
            "elapsed_seconds": round(end-start, 2),
            "active_human_seconds": round(totals["active"]+totals["edit"], 2),
            "first_draft_seconds": round(first-start, 2) if first is not None else None,
            "manual_edit_seconds": round(totals["edit"], 2),
            "model_wait_seconds": round(totals["waiting"], 2),
            "pause_seconds": round(totals["pause"], 2),
            "measurement": "manual_mode_switch"}


def grade(score, rubric):
    if score.get("critical_fact_errors") is None:
        raise ValueError("必须填写严重事实错误数")
    critical = score["critical_fact_errors"]
    if not isinstance(critical, int) or isinstance(critical, bool) or critical < 0:
        raise ValueError("严重事实错误数须为非负整数")
    dimensions = rubric["dimensions"]
    values = score["scores"]
    if set(values) != set(dimensions) or any(not isinstance(x, int) or isinstance(x, bool) or not 1 <= x <= 5 for x in values.values()):
        raise ValueError("五项评分须为 1 至 5 的整数")
    if any(spec["weight"] < 0 or not 1 <= spec["minimum"] <= 5 for spec in dimensions.values()):
        raise ValueError("权重或通过门槛无效")
    total_weight = sum(spec["weight"] for spec in dimensions.values())
    if total_weight <= 0:
        raise ValueError("权重总和必须大于零")
    weighted = sum(values[name] * spec["weight"] for name, spec in dimensions.items()) / total_weight
    delivery = score.get("delivery_requirements_met")
    if not isinstance(delivery, bool):
        raise ValueError("必须明确记录是否满足交付要求")
    passed = critical <= rubric["critical_fact_errors_allowed"] and all(values[name] >= spec["minimum"] for name, spec in dimensions.items()) and (delivery or not rubric["delivery_requirements_required"])
    return {"weighted_score": round(weighted, 2), "passed": passed}


def ratio(counts):
    if counts is None:
        return None
    numerator, denominator = counts["numerator"], counts["denominator"]
    if any(not isinstance(v, int) or isinstance(v, bool) for v in (numerator, denominator)) or not 0 <= numerator <= denominator:
        raise ValueError("计数必须为非负整数且分子不能大于分母")
    return round(numerator / denominator, 4) if denominator else None


def generate(runs, scores, rubric):
    ids = [run["run_id"] for run in runs]
    if len(ids) != len(set(ids)):
        raise ValueError("运行 ID 重复")
    results = []
    for run in runs:
        if run["arm"] not in ("A", "B") or run["outcome"] not in ("completed", "failed"):
            raise ValueError("实验组或状态无效")
        results.append({"record_type": "run", "case_id": run["case_id"], "id": run["run_id"], "arm": run["arm"], "outcome": run["outcome"], **metrics(run)})
    score_index = {score["blind_id"]: score for score in scores}
    if len(score_index) != len(scores):
        raise ValueError("匿名评分 ID 重复")
    for score in scores:
        result = {"record_type": "score", "case_id": score["case_id"], "id": score["blind_id"], "arm": "", "outcome": "scored", **grade(score, rubric)}
        result["fact_preservation"] = ratio(score.get("fact_preservation"))
        result["issue_resolution"] = ratio(score.get("issue_resolution"))
        result["critical_fact_errors"] = score["critical_fact_errors"]
        for name, value in score["scores"].items():
            result[name] = value
        if score.get("reference_blind_id"):
            reference = score_index.get(score["reference_blind_id"])
            if reference is None or reference["case_id"] != score["case_id"]:
                raise ValueError("原回答匿名评分不存在或用例不一致")
            grade(reference, rubric)
            for name, value in score["scores"].items():
                result[name + "_change"] = value - reference["scores"][name]
        results.append(result)
    return results


def main():
    parser = argparse.ArgumentParser(description="生成本地匿名评分与时间报告")
    parser.add_argument("--runs", type=Path, required=True, help="JSON 数组")
    parser.add_argument("--scores", type=Path, required=True, help="匿名评分 JSON 数组")
    parser.add_argument("--rubric", type=Path, required=True)
    parser.add_argument("--rubric-sha256", required=True, help="实验开始前登记的评分配置 SHA-256")
    parser.add_argument("--output-prefix", type=Path, required=True)
    args = parser.parse_args()
    actual_hash = hashlib.sha256(args.rubric.read_bytes()).hexdigest()
    if actual_hash != args.rubric_sha256:
        raise ValueError("评分配置哈希与实验前登记值不一致")
    runs, scores, rubric = (json.loads(path.read_text(encoding="utf-8")) for path in (args.runs, args.scores, args.rubric))
    rows = generate(runs, scores, rubric)
    fields = sorted({key for row in rows for key in row})
    csv_path = args.output_prefix.with_suffix(".csv")
    md_path = args.output_prefix.with_suffix(".md")
    if csv_path.exists() or md_path.exists():
        raise FileExistsError("报告文件已存在")
    with csv_path.open("x", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)
    with md_path.open("x", encoding="utf-8") as file:
        file.write(f"# 评测记录报告\n\n评分配置 SHA-256：{actual_hash}。评分仍使用盲评 ID；事实和问题比例的分母为零时显示空值。\n\n")
        file.write("| " + " | ".join(fields) + " |\n| " + " | ".join("---" for _ in fields) + " |\n")
        for row in rows:
            file.write("| " + " | ".join(str(row.get(field, "")).replace("|", "\\|").replace("\n", " ") for field in fields) + " |\n")
    print("已生成本地 CSV 和 Markdown 报告")


if __name__ == "__main__":
    main()
