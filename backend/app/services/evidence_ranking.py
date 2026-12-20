"""Local ranking of bounded evidence passages."""
import re
import os


def terms(text: str) -> set[str]:
    words = re.findall(r"[a-zA-Z0-9]+|[\u4e00-\u9fff]+", text.lower())
    return {token for word in words for token in ([word] if not re.search(r"[\u4e00-\u9fff]", word) else [word[i:i+2] for i in range(len(word)-1)]) if len(token) >= 2}


def rank_evidence(query: str, candidates: list[dict], limit: int = 6, per_source: int = 2, include_score: bool = False) -> list[dict]:
    query_terms = terms(query)
    ranked = []
    for candidate in candidates:
        # Split at paragraphs, preserving bounded excerpts and their source labels.
        for match in re.finditer(r"[^\n]+", candidate["text"]):
            paragraph = match.group()
            for offset in range(0, len(paragraph), 600):
                raw = paragraph[offset:offset + 600]
                excerpt = raw.strip()
                start = match.start() + offset + len(raw) - len(raw.lstrip())
                body_overlap = len(query_terms & terms(excerpt))
                title_overlap = len(query_terms & terms(candidate.get("title", ""))) if candidate["type"] == "material" else 0
                score = body_overlap + min(title_overlap, 6) * 0.8 - (3 if len(excerpt) < 20 else 0)
                if body_overlap or title_overlap:
                    if candidate.get("linked_to_resume"):
                        score += float(os.environ.get("NEXTROUND_EXPERIENCE_KEYWORD_BONUS", "1"))
                    ranked.append((score, {**candidate, "text": excerpt, "start": start, "end": start + len(excerpt)}))
    ranked.sort(key=lambda item: item[0], reverse=True)
    # Avoid filling the context with many passages from a single document.
    results, counts = [], {}
    for score, item in ranked:
        key = (item["type"], item["id"])
        if counts.get(key, 0) >= per_source:
            continue
        counts[key] = counts.get(key, 0) + 1
        if include_score:
            bonus = float(os.environ.get("NEXTROUND_EXPERIENCE_KEYWORD_BONUS", "1")) if item.get("linked_to_resume") else 0
            results.append({**item, "score": score, "association_bonus": bonus})
        else:
            results.append(item)
        if len(results) == limit:
            break
    return results
