"""User-scoped hybrid retrieval, with HNSW built from persisted vectors."""
import hashlib
import logging
import math
import os
import re
import threading
import uuid
from collections import OrderedDict
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from starlette.concurrency import run_in_threadpool

from app.db.models.interview_vector import InterviewVector
from app.services.evidence_ranking import terms
from app.services.local_embeddings import MODEL_ID, embed_texts

logger = logging.getLogger(__name__)


def passages(candidates):
    result = []
    for candidate in candidates:
        for match in re.finditer(r"[^\n]+", candidate["text"]):
            paragraph = match.group()
            for offset in range(0, len(paragraph), 200):
                raw = paragraph[offset:offset + 200]
                chunk = raw.strip()
                if chunk:
                    start = match.start() + offset + len(raw) - len(raw.lstrip())
                    result.append({**candidate, "text": chunk, "start": start, "end": start + len(chunk)})
    return result


def content_key(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def clear_empty_index(user_id):
    index_dir = Path(os.environ.get("NEXTROUND_HNSW_DIR", "/opt/nextround/rag/index"))
    if index_dir.is_dir():
        for path in index_dir.glob(f"{user_id}_*.usearch"):
            path.unlink(missing_ok=True)


async def ensure_vectors(db, user_id, chunks):
    unique = {content_key(item["text"]): item["text"] for item in chunks}
    vectors = {}
    keys = list(unique)
    for start in range(0, len(keys), 500):
        saved = (await db.execute(select(InterviewVector.content_hash, InterviewVector.embedding).where(
            InterviewVector.user_id == user_id, InterviewVector.model == MODEL_ID,
            InterviewVector.content_hash.in_(keys[start:start + 500])))).all()
        vectors.update(dict(saved))
    missing = [(key, text) for key, text in unique.items() if key not in vectors]
    for start in range(0, len(missing), 128):
        batch = missing[start:start + 128]
        computed = await run_in_threadpool(embed_texts, [text for _, text in batch])
        if len(computed) != len(batch):
            raise ValueError("向量模型返回的数据不完整。")
        rows = [{"id": uuid.uuid4(), "user_id": user_id, "model": MODEL_ID,
                 "content_hash": key, "embedding": vector} for (key, _), vector in zip(batch, computed, strict=True)]
        vectors.update((row["content_hash"], row["embedding"]) for row in rows)
        if db.bind.dialect.name == "postgresql":
            await db.execute(pg_insert(InterviewVector).values(rows).on_conflict_do_nothing(index_elements=["user_id", "model", "content_hash"]))
        else:
            db.add_all([InterviewVector(**row) for row in rows])
        await db.flush()
    return vectors


async def clear_stale_vectors(db, user_id, current_keys):
    """Only remove cached vectors no longer present in this user's full corpus."""
    existing = (await db.execute(select(InterviewVector.content_hash).where(
        InterviewVector.user_id == user_id, InterviewVector.model == MODEL_ID))).scalars().all()
    stale = [key for key in existing if key not in current_keys]
    for start in range(0, len(stale), 500):
        await db.execute(delete(InterviewVector).where(
            InterviewVector.user_id == user_id, InterviewVector.model == MODEL_ID,
            InterviewVector.content_hash.in_(stale[start:start + 500])))
    return len(stale)


# The index is scoped to the exact authorized candidate set. Keeping only two
# graphs bounds memory and makes a changed source create a fresh graph.
_graphs = OrderedDict()
_graph_lock = threading.Lock()


def approximate_keys(user_id, vectors, query_vector, limit, persist=False):
    import numpy as np
    from usearch.index import Index

    valid = {key: vector for key, vector in vectors.items()
             if len(vector) == len(query_vector) and all(math.isfinite(v) for v in vector)}
    if not valid:
        return set()
    keys = tuple(sorted(valid))
    signature = (str(user_id), MODEL_ID, keys)
    digest = hashlib.sha256((MODEL_ID + "\n" + "\n".join(keys)).encode()).hexdigest()
    index_dir = Path(os.environ.get("NEXTROUND_HNSW_DIR", "/opt/nextround/rag/index"))
    index_path = index_dir / f"{user_id}_{digest}.usearch"
    with _graph_lock:
        graph = _graphs.get(signature)
        if graph is None:
            graph = Index(ndim=len(query_vector), metric="cos", dtype="f32", connectivity=16, expansion_search=64)
            if persist and index_path.is_file():
                graph.load(str(index_path))
                if len(graph) != len(keys):
                    raise ValueError("向量索引与资料不一致，请重新建立索引。")
            else:
                graph.add(np.arange(len(keys), dtype=np.uint64), np.asarray([valid[key] for key in keys], dtype=np.float32))
                if persist:
                    index_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
                    temp_path = index_dir / f".{uuid.uuid4()}.tmp"
                    try:
                        graph.save(str(temp_path))
                        os.chmod(temp_path, 0o600)
                        os.replace(temp_path, index_path)
                    finally:
                        temp_path.unlink(missing_ok=True)
            _graphs[signature] = graph
            while len(_graphs) > 2:
                _graphs.popitem(last=False)
        else:
            _graphs.move_to_end(signature)
            if persist and not index_path.is_file():
                index_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
                temp_path = index_dir / f".{uuid.uuid4()}.tmp"
                try:
                    graph.save(str(temp_path))
                    os.chmod(temp_path, 0o600)
                    os.replace(temp_path, index_path)
                finally:
                    temp_path.unlink(missing_ok=True)
        if persist:
            for old_path in index_dir.glob(f"{user_id}_*.usearch"):
                if old_path != index_path:
                    old_path.unlink(missing_ok=True)
        found = graph.search(np.asarray(query_vector, dtype=np.float32), min(len(keys), max(64, limit * 10)))
        return {keys[int(match.key)] for match in found}


async def rank_vectors(db, user_id, query, candidates, limit=6, reconcile=False, per_source=2, include_score=False, allow_all=False):
    chunks = passages(candidates)
    if not chunks:
        if reconcile:
            await clear_stale_vectors(db, user_id, set())
            await run_in_threadpool(clear_empty_index, user_id)
        return []
    vectors = await ensure_vectors(db, user_id, chunks)
    if reconcile:
        await clear_stale_vectors(db, user_id, set(vectors))
    query_vector = (await run_in_threadpool(embed_texts, [query], query=True))[0]
    try:
        nearest = await run_in_threadpool(approximate_keys, user_id, vectors, query_vector, limit, reconcile)
    except ImportError:
        logger.exception("HNSW unavailable; falling back to exact vector search")
        nearest = set(vectors)
    query_terms = terms(query)
    ranked = []
    for item in chunks:
        key = content_key(item["text"])
        overlap = len(query_terms & terms(item["text"]))
        title_overlap = len(query_terms & terms(item.get("title", ""))) if item["type"] == "material" else 0
        if key not in nearest and not overlap and not title_overlap and not item.get("linked_to_resume"):
            continue
        vector = vectors[key]
        if len(vector) != len(query_vector) or not all(math.isfinite(v) for v in vector):
            continue
        similarity = sum(a * b for a, b in zip(query_vector, vector, strict=True))
        if allow_all or similarity >= 0.45 or overlap or title_overlap:
            short_penalty = 0.18 if len(item["text"]) < 20 else 0
            association_bonus = float(os.environ.get("NEXTROUND_EXPERIENCE_VECTOR_BONUS", "0.05")) if item.get("linked_to_resume") else 0
            ranked.append((similarity + min(overlap, 8) * 0.035 + min(title_overlap, 6) * 0.04 - short_penalty + association_bonus, item))
    ranked.sort(key=lambda value: value[0], reverse=True)
    result, counts = [], {}
    for score, item in ranked:
        key = (item["type"], item["id"])
        if counts.get(key, 0) >= per_source:
            continue
        counts[key] = counts.get(key, 0) + 1
        if include_score:
            bonus = float(os.environ.get("NEXTROUND_EXPERIENCE_VECTOR_BONUS", "0.05")) if item.get("linked_to_resume") else 0
            result.append({**item, "score": score, "association_bonus": bonus})
        else:
            result.append(item)
        if len(result) == limit:
            break
    return result
