"""Conservative matching against the user's question bank."""

import logging
import os
import re
import unicodedata
from collections import defaultdict

from starlette.concurrency import run_in_threadpool

from app.services.local_embeddings import embed_texts
from app.services.vector_retrieval import content_key, ensure_vectors

logger = logging.getLogger(__name__)
MIN_SIMILARITY = 0.70
MIN_MARGIN = 0.08


def normalize_question(text: str) -> str:
    text = re.sub(r"^\s*#{1,6}\s+", "", unicodedata.normalize("NFKC", text))
    return " ".join(text.casefold().split()).rstrip("?!。.")


def ranked_candidates(query_vectors, question_vectors):
    import numpy as np

    scores = np.asarray(query_vectors, dtype=np.float32) @ np.asarray(question_vectors, dtype=np.float32).T
    result = []
    for row in scores:
        top = row.argsort()[-2:][::-1]
        best = top[0]
        if row[best] >= MIN_SIMILARITY and (
            len(top) == 1 or row[best] - row[top[1]] >= MIN_MARGIN
        ):
            result.append(int(best))
        else:
            result.append(None)
    return result


async def suggest_question_links(db, user_id, pairs, questions):
    exact = defaultdict(list)
    for question in questions:
        normalized = normalize_question(question.content)
        if normalized:
            exact[normalized].append(question)

    matches, unmatched = {}, {}
    for index, text in pairs.items():
        normalized = normalize_question(text)
        if not normalized:
            continue
        candidates = exact.get(normalized, [])
        if len(candidates) == 1:
            matches[index] = candidates[0]
        elif not candidates and len(normalized) >= 6:
            unmatched[index] = text

    if not unmatched or not questions or os.environ.get("NEXTROUND_VECTOR_SEARCH", "").lower() != "true":
        return matches

    # Use the same first-passage cache key as the existing RAG index.
    excerpts = [re.split(r"\n+", item.content.strip(), maxsplit=1)[0][:200].strip() for item in questions]
    chunks = [{"text": text} for text in excerpts]
    try:
        vectors = await ensure_vectors(db, user_id, chunks)
        queries = await run_in_threadpool(embed_texts, [text[:200] for text in unmatched.values()], query=True)
        nearest = await run_in_threadpool(ranked_candidates, queries, [vectors[content_key(text)] for text in excerpts])
    except (ImportError, OSError) as exc:
        logger.warning("Local question matching unavailable (%s)", type(exc).__name__)
        return matches

    for index, candidate in zip(unmatched, nearest, strict=True):
        if candidate is not None:
            matches[index] = questions[candidate]
    return matches


def preserve_question_links(previous, current, links):
    """Carry links across answer edits and reordering when the question is unambiguous."""
    old_positions, new_positions = defaultdict(list), defaultdict(list)
    for index, pair in enumerate(previous):
        old_positions[pair["question"]].append(index)
    for index, pair in enumerate(current):
        new_positions[pair["question"]].append(index)

    preserved = {}
    for question, old_indices in old_positions.items():
        new_indices = new_positions.get(question, [])
        if len(old_indices) == len(new_indices) == 1:
            link = links.get(str(old_indices[0]))
            if link:
                preserved[str(new_indices[0])] = link
        elif old_indices == new_indices:
            # Duplicate questions are safe only when the exact pair is unchanged in place.
            for index in old_indices:
                if previous[index] == current[index] and str(index) in links:
                    preserved[str(index)] = links[str(index)]
    return preserved
