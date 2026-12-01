"""CPU-only local embedding model. No document text leaves the host."""
import os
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


def embed_texts(texts: list[str], *, query: bool = False) -> list[list[float]]:
    import numpy as np

    if not texts:
        return []
    tokenizer, session = _model()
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
