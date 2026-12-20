"""Offline regression tests for document imports without fixed size limits."""

import asyncio
import io
import unittest
import zipfile
from unittest.mock import patch
from uuid import uuid4

import pymupdf
from fastapi import UploadFile
from PIL import Image

from app.api.routes.v1.interview_library import validate_jd_images
from app.api.routes.v1.interview_sessions import parse_document
from app.schemas.interview_library import ResumeUpdate
from app.schemas.interview_session import SessionCreate
from app.services.file_upload import FileUploadService
from app.services.interview_document import extract_interview_document


class DocumentImportTest(unittest.TestCase):
    def test_pdf_over_20_pages_keeps_all_pages(self):
        with pymupdf.open() as document:
            for index in range(21):
                document.new_page().insert_text((72, 72), f"Interview page {index + 1}")
            data = document.tobytes()
        result = extract_interview_document(data, "long.pdf")
        self.assertIn("Interview page 1", result)
        self.assertIn("Interview page 21", result)

    def test_pdf_with_more_than_five_ocr_pages(self):
        with pymupdf.open() as document:
            for _ in range(6):
                document.new_page(width=100, height=100)
            data = document.tobytes()
        with patch("app.services.interview_document._ocr_image", return_value="扫描文字") as ocr:
            self.assertEqual(extract_interview_document(data, "scan.pdf").count("扫描文字"), 6)
            self.assertEqual(ocr.call_count, 6)

    def test_large_document_and_downstream_schemas(self):
        text = "a" * (10 * 1024 * 1024 + 1)
        self.assertEqual(extract_interview_document(text.encode(), "long.txt"), text)
        self.assertEqual(FileUploadService.validate_upload("application/pdf", len(text)), (True, None))
        self.assertEqual(len(SessionCreate(project_id=uuid4(), title="test", raw_transcript=text).raw_transcript), len(text))
        self.assertEqual(len(ResumeUpdate(title="test", content=text).content), len(text))

    def test_parse_endpoint_reads_the_entire_large_file(self):
        data = b"a" * (10 * 1024 * 1024 + 1)
        file = UploadFile(filename="long.txt", file=io.BytesIO(data))
        result = asyncio.run(parse_document(user=object(), file=file))
        self.assertEqual(len(result.text), len(data))

    def test_word_xml_above_previous_limit(self):
        text = "a" * (20 * 1024 * 1024 + 1)
        xml = f'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:document>'
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("word/document.xml", xml)
        self.assertEqual(len(extract_interview_document(buffer.getvalue(), "long.docx")), len(text))

    def test_more_than_five_jd_images(self):
        image = io.BytesIO()
        Image.new("RGB", (4, 4), "white").save(image, format="PNG")
        files = [UploadFile(filename=f"jd-{index}.png", file=io.BytesIO(image.getvalue())) for index in range(6)]
        self.assertEqual(len(asyncio.run(validate_jd_images(files))), 6)


if __name__ == "__main__":
    unittest.main()
