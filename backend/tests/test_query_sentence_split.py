"""Offline checks against the installed local embedding tokenizer."""
import os
import unittest
from pathlib import Path

from app.services.local_embeddings import QUERY_PREFIX, split_query_text


@unittest.skipUnless(Path(os.getenv('NEXTROUND_EMBEDDING_PATH', '/opt/nextround/rag/model'), 'tokenizer.json').is_file(), 'local tokenizer unavailable')
class QuerySentenceSplitTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from tokenizers import Tokenizer
        cls.tokenizer = Tokenizer.from_file(str(Path(os.getenv('NEXTROUND_EMBEDDING_PATH', '/opt/nextround/rag/model')) / 'tokenizer.json'))

    def assert_complete_and_bounded(self, text, windows):
        self.assertEqual(''.join(windows), text)
        for window in windows:
            self.assertLessEqual(len(self.tokenizer.encode(QUERY_PREFIX + window).ids), 512)

    def test_short_three_fields_are_one_query(self):
        text = '介绍项目？\n这是原回答。\n请补充设计原因。'
        self.assertEqual(split_query_text(text), [text])

    def test_long_text_uses_complete_sentences_and_keeps_final_instruction(self):
        text = '介绍项目？\n' + ('这是一段完整的项目背景和方案。' * 100) + '\n请补充设计原因。'
        windows = split_query_text(text)
        self.assertGreater(len(windows), 1)
        self.assert_complete_and_bounded(text, windows)
        self.assertTrue(all(window.endswith(('。', '？', '！')) for window in windows[:-1]))
        self.assertIn('请补充设计原因。', windows[-1])

    def test_oversized_sentence_prefers_comma(self):
        text = ('甲' * 300) + '，' + ('乙' * 300) + '，' + ('丙' * 300) + '。'
        windows = split_query_text(text)
        self.assert_complete_and_bounded(text, windows)
        self.assertTrue(windows[0].endswith('，'))

    def test_unpunctuated_sentence_falls_back_without_losing_text(self):
        text = '甲' * 1200
        windows = split_query_text(text)
        self.assertGreater(len(windows), 1)
        self.assert_complete_and_bounded(text, windows)
