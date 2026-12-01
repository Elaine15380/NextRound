"""Offline CSV extraction tests."""
import unittest

from app.core.exceptions import BadRequestError
from app.services.interview_document import extract_interview_document


class CsvTest(unittest.TestCase):
    def test_utf8_and_quoted_cells(self):
        content = '项目,职责,备注\n"产品,搜索",策略,"多行\n内容"\n'
        self.assertEqual(extract_interview_document(content.encode("utf-8-sig"), "项目.csv"), "项目\t职责\t备注\n产品,搜索\t策略\t多行 内容")

    def test_gb18030_and_empty(self):
        self.assertEqual(extract_interview_document("项目,职责\n搜索,策略".encode("gb18030"), "项目.CSV"), "项目\t职责\n搜索\t策略")
        with self.assertRaises(BadRequestError):
            extract_interview_document(b",,\n", "empty.csv")
        with self.assertRaises(BadRequestError):
            extract_interview_document(b'"unclosed', "invalid.csv")

    def test_oversized_extracted_text_is_rejected(self):
        with self.assertRaises(BadRequestError):
            extract_interview_document(b"a" * 20001, "large.csv")

    def test_material_limit_accepts_30000_and_rejects_30001(self):
        self.assertEqual(len(extract_interview_document(b"a" * 30000, "large.csv", 30000)), 30000)
        with self.assertRaisesRegex(BadRequestError, "30000"):
            extract_interview_document(b"a" * 30001, "large.csv", 30000)
