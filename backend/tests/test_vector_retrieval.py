"""Offline semantic retrieval tests: fake vectors, no remote models."""
import unittest
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4
from sqlalchemy import Column, MetaData, Table, Uuid, create_engine, select
from sqlalchemy.orm import Session
from app.db.models.interview_vector import InterviewVector
from app.services.vector_retrieval import rank_vectors, clear_stale_vectors, content_key, approximate_keys, _graphs


class AsyncDB:
    def __init__(self, session):
        self.session = session
        self.bind = session.bind
    async def execute(self, stmt):
        return self.session.execute(stmt)
    def add_all(self, rows):
        self.session.add_all(rows)
    async def flush(self):
        self.session.flush()


def fake_embedding(texts, *, query=False):
    return [[1.0, 0.0] if query or "搜索" in text else [0.0, 1.0] for text in texts]


class VectorTest(unittest.IsolatedAsyncioTestCase):
    async def test_title_and_short_fragment_affect_selection(self):
        engine = create_engine("sqlite:///:memory:")
        meta = MetaData()
        Table("users", meta, Column("id", Uuid, primary_key=True))
        InterviewVector.__table__.to_metadata(meta)
        meta.create_all(engine)
        candidates = [
            {"type": "material", "id": "a", "title": "库存盘点项目", "text": "完整的资源操作流程和权限校验设计方案。"},
            {"type": "material", "id": "b", "title": "其他", "text": "项目介绍"},
        ]
        with Session(engine) as session, patch("app.services.vector_retrieval.embed_texts", return_value=[[0.8, 0.6], [0.8, 0.6]]) as embed:
            embed.side_effect = lambda texts, query=False: [[1.0, 0.0] if query else [0.8, 0.6] for _ in texts]
            result = await rank_vectors(AsyncDB(session), uuid4(), "库存盘点项目介绍", candidates)
            self.assertEqual(result[0]["id"], "a")
        engine.dispose()

    async def test_update_is_indexed_and_old_cache_removed_on_next_global_search(self):
        engine = create_engine("sqlite:///:memory:")
        meta = MetaData()
        Table("users", meta, Column("id", Uuid, primary_key=True))
        InterviewVector.__table__.to_metadata(meta)
        meta.create_all(engine)
        owner = uuid4()
        with tempfile.TemporaryDirectory() as directory, Session(engine) as session, patch.dict("os.environ", {"NEXTROUND_HNSW_DIR": directory}), patch("app.services.vector_retrieval.embed_texts", side_effect=fake_embedding):
            db = AsyncDB(session)
            item = {"type": "material", "id": "a", "title": "项目资料", "text": "搜索质量旧方案"}
            await rank_vectors(db, owner, "搜索", [item], reconcile=True)
            item["text"] = "搜索质量新方案"
            result = await rank_vectors(db, owner, "搜索", [item], reconcile=True)
            self.assertEqual(result[0]["text"], "搜索质量新方案")
            records = session.execute(select(InterviewVector)).scalars().all()
            self.assertEqual([row.content_hash for row in records], [content_key("搜索质量新方案")])
            self.assertEqual(len(list(Path(directory).glob("*.usearch"))), 1)
        engine.dispose()

    async def test_semantic_matches_cache_updates_and_user_isolation(self):
        engine = create_engine("sqlite:///:memory:")
        meta = MetaData()
        Table("users", meta, Column("id", Uuid, primary_key=True))
        InterviewVector.__table__.to_metadata(meta)
        meta.create_all(engine)
        owner, other = uuid4(), uuid4()
        with Session(engine) as session, patch("app.services.vector_retrieval.embed_texts", side_effect=fake_embedding) as embed:
            db = AsyncDB(session)
            candidates = [{"type": "material", "id": "a", "title": "项目资料", "text": "负责搜索质量策略"}]
            result = await rank_vectors(db, owner, "改善结果相关性", candidates)
            self.assertEqual(result[0]["title"], "项目资料")
            self.assertEqual(embed.call_count, 2)
            await rank_vectors(db, owner, "改善结果相关性", candidates)
            self.assertEqual(embed.call_count, 3)  # cached document; only query recomputed
            candidates[0]["text"] = "搜索质量的新方案"
            await rank_vectors(db, owner, "改善结果相关性", candidates)
            self.assertEqual(embed.call_count, 5)
            await rank_vectors(db, other, "改善结果相关性", candidates)
            self.assertEqual(embed.call_count, 7)  # another user's vectors are never reused
            removed = await clear_stale_vectors(db, owner, {content_key("搜索质量的新方案")})
            self.assertEqual(removed, 1)
            records = session.execute(select(InterviewVector)).scalars().all()
            self.assertEqual(sum(item.user_id == owner for item in records), 1)
            self.assertEqual(sum(item.user_id == other for item in records), 1)
        engine.dispose()


class HnswTest(unittest.TestCase):
    def test_index_is_scoped_persisted_and_outdated_files_removed(self):
        with tempfile.TemporaryDirectory() as directory, patch.dict("os.environ", {"NEXTROUND_HNSW_DIR": directory}):
            owner, other = uuid4(), uuid4()
            _graphs.clear()
            self.assertEqual(approximate_keys(owner, {"a": [1.0, 0.0], "b": [0.0, 1.0]}, [1.0, 0.0], 1, True), {"a", "b"})
            old = list(Path(directory).glob(f"{owner}_*.usearch"))
            self.assertEqual(len(old), 1)
            approximate_keys(other, {"c": [1.0, 0.0]}, [1.0, 0.0], 1, True)
            approximate_keys(owner, {"a": [1.0, 0.0]}, [1.0, 0.0], 1, True)
            self.assertFalse(old[0].exists())
            self.assertEqual(len(list(Path(directory).glob(f"{owner}_*.usearch"))), 1)
            self.assertEqual(len(list(Path(directory).glob(f"{other}_*.usearch"))), 1)
