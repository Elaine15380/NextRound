"""Synthetic retrieval checks for candidate merging and the document budget."""
import unittest
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from app.services.interview_retrieval import retrieve_project_evidence


class ProjectMultiQueryTest(unittest.IsolatedAsyncioTestCase):
    async def test_merges_duplicate_hits_keeps_single_hit_and_more_than_three_documents(self):
        docs = [{'type': 'material', 'id': str(i), 'title': f'资料{i}', 'text': f'文档{i}命中内容'} for i in range(4)]
        hits = [{**doc, 'start': 0, 'end': len(doc['text']), 'score': 0.9} for doc in docs]
        rank = AsyncMock(side_effect=[hits[:3], [hits[0], hits[3]]])
        report = {}
        with patch('app.services.interview_retrieval.collect_evidence', new=AsyncMock(return_value=docs)), \
             patch('app.services.local_embeddings.split_query_text', side_effect=lambda value: [value]), \
             patch('app.services.vector_retrieval.rank_vectors', new=rank), \
             patch.dict('os.environ', {'NEXTROUND_VECTOR_SEARCH': 'true'}):
            result = await retrieve_project_evidence(None, uuid4(), '问题', None, budget_tokens=10000,
                                                     query_parts=['问题', '答案'], report=report)
        self.assertEqual(len(result), 4)
        self.assertEqual(report['candidate_chunks'], 4)
        self.assertEqual(len(report['candidate_chunk_sources'][0]['query_hits']), 2)
        self.assertTrue(all(item['content_scope'] == 'full' for item in result))

    async def test_top_20_applies_after_query_results_are_combined(self):
        docs = [{'type': 'material', 'id': str(i), 'title': f'资料{i}', 'text': f'资料{i}内容'} for i in range(40)]
        hits = [{**doc, 'start': 0, 'end': len(doc['text'])} for doc in docs]
        report = {}
        rank = AsyncMock(return_value=hits)
        with patch('app.services.interview_retrieval.collect_evidence', new=AsyncMock(return_value=docs)), \
             patch('app.services.local_embeddings.split_query_text', return_value=['查询']), \
             patch('app.services.vector_retrieval.rank_vectors', new=rank), \
             patch.dict('os.environ', {'NEXTROUND_VECTOR_SEARCH': 'true'}):
            result = await retrieve_project_evidence(None, uuid4(), '查询', None, budget_tokens=100000, report=report)
        self.assertEqual(report['candidate_chunks'], 20)
        self.assertEqual(len(result), 20)
        self.assertEqual(rank.await_args.kwargs['limit'], 20)
        self.assertEqual(rank.await_args.kwargs['per_source'], 20)
