"""CPU-only local embedding model. No document text leaves the host."""
import os
import re
from functools import lru_cache
from pathlib import Path

MODEL_ID = "bge-small-zh-v1.5-int8-v1"
QUERY_PREFIX = "为这个句子生成表示以用于检索相关文章："


@lru_cache(maxsize=1)
def _model():
    import onnxruntime as ort
    from tokenizers import Tokenizer

    root = Path(os.environ.get("NEXTROUND_EMBEDDING_PATH", "/opt/nextround/rag/model"))
    tokenizer = Tokenizer.from_file(str(root / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=256)
    tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    session = ort.InferenceSession(str(root / "model_int8.onnx"), sess_options=options, providers=["CPUExecutionProvider"])
    return tokenizer, session


@lru_cache(maxsize=1)
def _query_tokenizer():
    from tokenizers import Tokenizer
    root = Path(os.environ.get("NEXTROUND_EMBEDDING_PATH", "/opt/nextround/rag/model"))
    tokenizer = Tokenizer.from_file(str(root / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=512)
    tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")
    return tokenizer


def split_query_text(text: str) -> list[str]:
    """Pack complete sentences under the query token limit without dropping text."""
    from tokenizers import Tokenizer
    root = Path(os.environ.get("NEXTROUND_EMBEDDING_PATH", "/opt/nextround/rag/model"))
    tokenizer = Tokenizer.from_file(str(root / "tokenizer.json"))
    if len(tokenizer.encode(QUERY_PREFIX + text).ids) <= 512:
        return [text] if text.strip() else []
    result = []
    while text:
        if len(tokenizer.encode(QUERY_PREFIX + text).ids) <= 512:
            result.append(text)
            break
        # Find the largest fitting prefix, then prefer a complete sentence.
        low, high = 1, len(text)
        while low < high:
            mid = (low + high + 1) // 2
            if len(tokenizer.encode(QUERY_PREFIX + text[:mid]).ids) <= 512:
                low = mid
            else:
                high = mid - 1
        while low > 0 and len(tokenizer.encode(QUERY_PREFIX + text[:low]).ids) > 512:
            low -= 1
        if low == 0:
            raise ValueError("查询前缀或单个字符超过本地模型输入限制。")
        prefix = text[:low]
        sentences = [match for match in re.finditer(r'[。！？!?]+[”’」』）)]*|(?<!\d)\.(?=\s|$)', text) if match.end() <= low]
        if sentences:
            cut = sentences[-1].end()
        else:
            # An oversized sentence: use a natural clause boundary if available.
            clauses = list(re.finditer(r'[；;，,、\n]', prefix))
            cut = clauses[-1].end() if clauses else low
        result.append(text[:cut])
        text = text[cut:]
    return result


def embed_texts(texts: list[str], *, query: bool = False) -> list[list[float]]:
    import numpy as np

    if not texts:
        return []
    tokenizer, session = _model()
    if query:
        tokenizer = _query_tokenizer()
    vectors = []
    for start in range(0, len(texts), 32):
        batch = texts[start:start + 32]
        encodings = tokenizer.encode_batch([QUERY_PREFIX + text if query else text for text in batch])
        inputs = {"input_ids": np.array([e.ids for e in encodings], dtype=np.int64),
                  "attention_mask": np.array([e.attention_mask for e in encodings], dtype=np.int64)}
        if any(item.name == "token_type_ids" for item in session.get_inputs()):
            inputs["token_type_ids"] = np.array([e.type_ids for e in encodings], dtype=np.int64)
        embeddings = session.run(None, inputs)[0][:, 0, :]
        norms = np.linalg.norm(embeddings, axis=1, keepdims=True)
        embeddings = embeddings / np.maximum(norms, 1e-12)
        vectors.extend(embeddings.astype(float).tolist())
    return vectors
