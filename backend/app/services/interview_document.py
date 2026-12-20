"""Extract reviewable text from local documents without external services."""

import csv
import io
import os
import shutil
import subprocess
import sys
import zipfile
from xml.etree import ElementTree

from PIL import Image

from app.core.exceptions import AppException, BadRequestError

# Image size is not capped; supported formats are still validated.
Image.MAX_IMAGE_PIXELS = None

WORD_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


class OcrUnavailable(AppException):
    message = "本地 OCR 尚未配置或暂时不可用"
    code = "OCR_UNAVAILABLE"
    status_code = 503


def _ocr_image(data: bytes) -> str:
    executable = shutil.which("tesseract")
    if executable is None:
        raise OcrUnavailable()
    try:
        from PIL import UnidentifiedImageError

        with Image.open(io.BytesIO(data)) as image:
            if image.format not in ("PNG", "JPEG", "WEBP", "GIF"):
                raise BadRequestError(message="不支持此图片格式")
            # Always send a decoded PNG to Tesseract; do not write the image to disk.
            png = io.BytesIO()
            image.convert("RGB").save(png, format="PNG")
        ocr_env = {"PATH": os.defpath, "OMP_THREAD_LIMIT": "1"}
        if "TESSDATA_PREFIX" in os.environ:
            ocr_env["TESSDATA_PREFIX"] = os.environ["TESSDATA_PREFIX"]
        result = subprocess.run(
            [executable, "stdin", "stdout", "-l", "chi_sim+eng", "--psm", "6"],
            input=png.getvalue(), capture_output=True, timeout=30, check=False,
            env=ocr_env,
        )
        if result.returncode:
            raise OcrUnavailable()
        return result.stdout.decode("utf-8").strip()
    except (ImportError, subprocess.TimeoutExpired, OSError, UnicodeDecodeError) as exc:
        raise OcrUnavailable() from exc
    except (UnidentifiedImageError, Image.DecompressionBombError, ValueError) as exc:
        raise BadRequestError(message="无法读取图片，请检查图片格式和尺寸") from exc


def extract_interview_document(data: bytes, filename: str) -> str:
    if filename.lower().endswith(".csv"):
        try:
            try:
                text = data.decode("utf-8-sig")
            except UnicodeDecodeError:
                text = data.decode("gb18030")
            lines = []
            csv.field_size_limit(sys.maxsize)
            for row in csv.reader(io.StringIO(text, newline=""), strict=True):
                values = [value.replace("\r", " ").replace("\n", " ").replace("\t", " ") for value in row]
                while values and not values[-1].strip():
                    values.pop()
                if values and any(value.strip() for value in values):
                    line = "\t".join(values)
                    lines.append(line)
            content = "\n".join(lines)
        except (UnicodeDecodeError, csv.Error) as exc:
            raise BadRequestError(message="无法读取 CSV 文件，请检查格式或使用 UTF-8、GB18030 编码") from exc
    elif filename.lower().endswith((".txt", ".md")):
        try:
            content = data.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise BadRequestError(message="文本文件请使用 UTF-8 编码") from exc
    elif filename.lower().endswith(".pdf"):
        try:
            import pymupdf

            with pymupdf.open(stream=data, filetype="pdf") as document:
                if document.needs_pass:
                    raise BadRequestError(message="不支持加密的 PDF 文件")
                pages = []
                for page in document:
                    text = page.get_text("text")
                    # Scanned pages may contain a tiny text layer (e.g. a page number).
                    needs_ocr = not text.strip() or (len(text.strip()) < 30 and bool(page.get_images(full=True)))
                    if needs_ocr:
                        pixmap = page.get_pixmap(matrix=pymupdf.Matrix(2, 2), alpha=False)
                        ocr_text = _ocr_image(pixmap.tobytes("png"))
                        if not ocr_text and not text.strip():
                            raise BadRequestError(message="PDF 页面未识别到文字，请检查文件或手动输入")
                        if ocr_text:
                            text = f"{text.strip()}\n{ocr_text}" if text.strip() else ocr_text
                    pages.append(text)
                content = "\n".join(pages)
        except ImportError as exc:
            raise BadRequestError(message="PDF 解析组件尚未安装") from exc
        except (BadRequestError, OcrUnavailable):
            raise
        except Exception as exc:
            raise BadRequestError(message="无法读取 PDF 文件，请检查文件是否损坏") from exc
    elif filename.lower().endswith((".png", ".jpg", ".jpeg", ".webp", ".gif")):
        content = _ocr_image(data)
        if not content:
            raise BadRequestError(message="图片未识别到文字，请检查文件或手动输入")
    elif filename.lower().endswith(".docx"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                info = archive.getinfo("word/document.xml")
                xml = archive.read(info)
            if b"\x00" in xml or b"<!DOCTYPE" in xml.upper() or b"<!ENTITY" in xml.upper():
                raise BadRequestError(message="Word 文档格式不受支持")
            root = ElementTree.fromstring(xml)
            paragraphs = []
            for paragraph in root.iter(WORD_NS + "p"):
                parts = []
                for node in paragraph.iter():
                    if node.tag == WORD_NS + "t":
                        parts.append(node.text or "")
                    elif node.tag == WORD_NS + "tab":
                        parts.append("\t")
                    elif node.tag in (WORD_NS + "br", WORD_NS + "cr"):
                        parts.append("\n")
                text = "".join(parts)
                if text.strip():
                    paragraphs.append(text)
            content = "\n".join(paragraphs)
        except (zipfile.BadZipFile, KeyError, ElementTree.ParseError, RuntimeError, OSError) as exc:
            raise BadRequestError(message="无法读取 Word 文件，请检查文件是否损坏或加密") from exc
    else:
        raise BadRequestError(message="文件格式不受支持，请使用 PDF、DOCX、CSV、TXT 或常见图片格式")
    content = content.strip()
    if not content:
        raise BadRequestError(message="未提取到文字，请检查文件内容")
    return content
