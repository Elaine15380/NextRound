"""Create a browsable local package without ranking or grading information."""

import argparse
import hashlib
import json
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--snapshot", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    snapshot = json.loads(args.snapshot.read_text(encoding="utf-8"))
    if args.output.exists():
        raise FileExistsError("输出目录已存在")
    args.output.mkdir(parents=True, mode=0o700)
    task = snapshot["task_input"]
    (args.output / "task.json").write_text(json.dumps(task, ensure_ascii=False, indent=2), encoding="utf-8")
    manifest = []
    for index, item in enumerate(snapshot["retrievable_corpus"], 1):
        if item["type"] not in {"resume", "material", "question", "answer", "job_description", "round_summary", "round_questions", "transcript", "confirmed_pair"}:
            raise ValueError("不支持的来源类型")
        folder = args.output / item["type"]
        folder.mkdir(exist_ok=True)
        filename = f"{index:04d}.txt"
        (folder / filename).write_text(item["text"], encoding="utf-8")
        manifest.append({"type": item["type"], "id": item["id"], "title": item["title"], "file": f"{item['type']}/{filename}", "sha256": hashlib.sha256(item["text"].encode()).hexdigest()})
    (args.output / "manifest.json").write_text(json.dumps({"snapshot_id": snapshot["snapshot_id"], "content_sha256": snapshot["content_sha256"], "items": manifest}, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
