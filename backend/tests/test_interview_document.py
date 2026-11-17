"""Local document extraction, including malformed and oversized input."""

import io
import zipfile

import pytest
import pymupdf

from app.core.exceptions import BadRequestError
from app.services.interview_document import OcrUnavailable, extract_interview_document


def docx(xml):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("word/document.xml", xml)
    return buffer.getvalue()


def test_word_extracts_paragraphs_and_table_text():
    xml = b'''<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Question</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Answer</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>'''
    assert extract_interview_document(docx(xml), "interview.docx") == "Question\nAnswer"


def test_invalid_or_unsupported_documents_fail_clearly():
    assert extract_interview_document("面试文本".encode(), "a.txt") == "面试文本"
    for data, filename in [(b"not a docx", "a.docx"), (b"image", "a.bmp"), (b"\xff", "a.txt")]:
        with pytest.raises(BadRequestError):
            extract_interview_document(data, filename)


def test_word_line_breaks_are_preserved():
    xml = b'''<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Question</w:t><w:br/><w:t>Answer</w:t></w:r></w:p></w:body></w:document>'''
    assert extract_interview_document(docx(xml), "interview.docx") == "Question\nAnswer"


def test_pdf_text_and_scanned_pdf(monkeypatch):
    with pymupdf.open() as document:
        document.new_page().insert_text((72, 72), "Interview question")
        pdf = document.tobytes()
    assert "Interview question" in extract_interview_document(pdf, "a.pdf")
    with pymupdf.open() as document:
        document.new_page()
        empty_pdf = document.tobytes()
    monkeypatch.setattr("app.services.interview_document._ocr_image", lambda data: "识别后的文字")
    assert extract_interview_document(empty_pdf, "a.pdf") == "识别后的文字"


def test_image_ocr_unavailable_is_explicit(monkeypatch):
    monkeypatch.setattr("app.services.interview_document.shutil.which", lambda _: None)
    with pytest.raises(OcrUnavailable):
        extract_interview_document(b"image", "a.png")


def test_image_ocr_uses_local_engine(monkeypatch):
    from PIL import Image

    png = io.BytesIO()
    Image.new("RGB", (10, 10), "white").save(png, format="PNG")
    monkeypatch.setattr("app.services.interview_document.shutil.which", lambda _: "/usr/bin/tesseract")

    def fake_run(args, **kwargs):
        assert args[1:3] == ["stdin", "stdout"]
        assert kwargs["input"].startswith(b"\x89PNG")
        return type("Result", (), {"returncode": 0, "stdout": "识别文字".encode()})()

    monkeypatch.setattr("app.services.interview_document.subprocess.run", fake_run)
    assert extract_interview_document(png.getvalue(), "a.png") == "识别文字"


def test_pdf_with_image_and_small_text_layer_uses_ocr(monkeypatch):
    from PIL import Image

    image = io.BytesIO()
    Image.new("RGB", (30, 30), "white").save(image, format="PNG")
    with pymupdf.open() as document:
        page = document.new_page()
        page.insert_text((72, 72), "1")
        page.insert_image(pymupdf.Rect(100, 100, 300, 300), stream=image.getvalue())
        pdf = document.tobytes()
    monkeypatch.setattr("app.services.interview_document._ocr_image", lambda _: "正文内容")
    result = extract_interview_document(pdf, "scan.pdf")
    assert "1" in result and "正文内容" in result
