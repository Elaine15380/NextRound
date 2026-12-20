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

    def test_long_text_and_wide_or_long_tables_are_not_truncated(self):
        self.assertEqual(len(extract_interview_document(b"a" * 150000, "large.csv")), 150000)
        columns = ",".join(["x"] * 201)
        rows = "\n".join([columns] * 10001)
        result = extract_interview_document(rows.encode(), "table.csv")
        self.assertEqual(len(result.splitlines()), 10001)
        self.assertEqual(len(result.splitlines()[0].split("\t")), 201)
