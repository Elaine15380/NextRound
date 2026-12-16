"""Offline tests for evidence selection; no AI model or network is used."""
import unittest

from app.services.evidence_ranking import rank_evidence


class EvidenceRankingTest(unittest.TestCase):
    def test_title_matches_help_relevant_material(self):
        sources = [
            {"type": "material", "id": "1", "title": "库存盘点项目", "text": "流程整合减少人工操作与执行风险。"},
            {"type": "material", "id": "2", "title": "其他资料", "text": "介绍一个项目经历用于面试。"},
        ]
        self.assertEqual(rank_evidence("库存盘点项目经历", sources)[0]["id"], "1")
    def test_relevant_passages_are_ranked_and_labeled(self):
        sources = [
            {"type": "material", "id": "1", "title": "项目资料", "text": "负责流量治理策略，分析搜索流量质量。"},
            {"type": "resume", "id": "2", "title": "简历", "text": "参与招聘流程设计。"},
        ]
        results = rank_evidence("如何进行流量治理", sources)
        self.assertEqual(results[0]["title"], "项目资料")
        self.assertEqual(results[0]["type"], "material")
        self.assertEqual(results[0]["text"], sources[0]["text"])

    def test_bounds_context_and_limits_repeated_sources(self):
        results = rank_evidence("流量治理", [{"type": "material", "id": "1", "title": "资料", "text": "流量治理\n" * 12}])
        self.assertEqual(len(results), 2)
        self.assertTrue(all(len(item["text"]) <= 600 for item in results))

    def test_no_evidence_for_unrelated_query(self):
        self.assertEqual(rank_evidence("python", [{"type": "resume", "id": "1", "title": "简历", "text": "面试准备"}]), [])
