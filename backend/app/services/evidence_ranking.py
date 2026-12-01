"""Local ranking of bounded evidence passages."""
import re


def terms(text: str) -> set[str]:
    words = re.findall(r"[a-zA-Z0-9]+|[\u4e00-\u9fff]+", text.lower())
    return {token for word in words for token in ([word] if not re.search(r"[\u4e00-\u9fff]", word) else [word[i:i+2] for i in range(len(word)-1)]) if len(token) >= 2}


def rank_evidence(query: str, candidates: list[dict], limit: int = 6) -> list[dict]:
    query_terms = terms(query)
    ranked = []
    for candidate in candidates:
        # Split at paragraphs, preserving bounded excerpts and their source labels.
        for paragraph in re.split(r"\n+", candidate["text"]):
            for offset in range(0, len(paragraph), 600):
                excerpt = paragraph[offset:offset + 600].strip()
                score = len(query_terms & terms(excerpt))
                if score:
                    ranked.append((score, {**candidate, "text": excerpt}))
    ranked.sort(key=lambda item: item[0], reverse=True)
    # Avoid filling the context with many passages from a single document.
    results, counts = [], {}
    for _, item in ranked:
        key = (item["type"], item["id"])
        if counts.get(key, 0) >= 2:
            continue
        counts[key] = counts.get(key, 0) + 1
        results.append(item)
        if len(results) == limit:
            break
    return results
