"""
app/indexing/embeddings.py
============================
Embedding provider dang dung that trong pipeline (Postgres + pgvector).

Phase 1 dung HuggingFaceAPIEmbeddings (all-MiniLM-L6-v2, 384-dim, khong
phan biet query/document) - da bi xoa cung ChromaDB.
Gemini gemini-embedding-001 (768-dim qua MRL
truncation) thay the hoan toan (embedding tot hon, free tier, phan biet query/document).
"""

import sys
import time
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from functools import lru_cache

from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from app.config import settings

EMBEDDING_DIM = 768

# Free tier Gemini: quota "embed_content_free_tier_requests" tinh theo SO
# LUONG DUOC EMBED trong 1 phut (khong phai so HTTP request) - gui 1 batch
# 100 text trong 1 call van tinh la 100 don vi quota. Voi paper >100 chunk,
# PHAI cho giua cac batch de tranh 429 RESOURCE_EXHAUSTED (da gap that khi
# upload 1 paper 182 chunks).
_GEMINI_FREE_TIER_BATCH = 100
_GEMINI_FREE_TIER_COOLDOWN_SEC = 61


class JobDeadlineExceeded(RuntimeError):
    """Job nen sap het ngan sach thoi gian (Vercel cat o 300 s): dung gon thay vi bi cat ngang."""


class GeminiEmbeddingProvider:
    """
    Embed van ban qua Gemini API, truncate con 768-dim bang MRL (Matryoshka
    Representation Learning - model duoc train de cac chieu dau tien van giu
    chat luong tot ngay ca khi cat bot, khac voi cat ngau nhien).

    Dung task_type BAT DOI XUNG (asymmetric): RETRIEVAL_DOCUMENT luc index,
    RETRIEVAL_QUERY luc tim kiem - dung dung bai toan retrieval. Phase 1
    (HuggingFaceAPIEmbeddings) dung chung 1 cach embed cho ca 2 chieu.

    Interface giu giong HuggingFaceAPIEmbeddings (embed_documents/embed_query)
    de repository.py khong can biet dang dung provider nao.
    """

    MODEL_NAME = "models/gemini-embedding-001"

    def __init__(self, api_key: str = "", dim: int = EMBEDDING_DIM):
        from langchain_google_genai import GoogleGenerativeAIEmbeddings

        resolved_key = api_key or settings.gemini_api_key
        if not resolved_key:
            raise ValueError(
                "GEMINI_API_KEY chua duoc cau hinh trong .env! "
                "Truy cap https://aistudio.google.com/apikey de lay key mien phi."
            )

        self.dim = dim
        self._client = GoogleGenerativeAIEmbeddings(
            model=self.MODEL_NAME,
            google_api_key=resolved_key,
        )

    def embed_documents(self, texts: list[str], deadline: float | None = None) -> list[list[float]]:
        """
        Embed danh sach chunk luc index (task_type=RETRIEVAL_DOCUMENT).

        Tu chia batch <=100 va CHU DONG cho 61s giua cac batch (khong chi
        dua vao retry/backoff phan ung) - quota free tier tinh theo phut,
        goi lien tuc nhieu batch trong cung 1 phut van se bi 429 du moi
        batch rieng le <=100. Paper cang nhieu chunk, upload cang lau (vd
        182 chunks = 2 batch = cho ~61s) - danh doi thuc su cua free tier,
        khong phai bug can "toi uu" di.

        deadline (time.monotonic()): neu nghi 61 s roi goi tiep se vuot -> raise
        JobDeadlineExceeded TRUOC khi nghi (job ghi failed + hoan luot ngay).
        """
        if not texts:
            return []

        all_embeddings: list[list[float]] = []
        for i in range(0, len(texts), _GEMINI_FREE_TIER_BATCH):
            batch = texts[i : i + _GEMINI_FREE_TIER_BATCH]
            if i > 0:
                if deadline is not None and time.monotonic() + _GEMINI_FREE_TIER_COOLDOWN_SEC > deadline:
                    raise JobDeadlineExceeded(
                        f"Het ngan sach thoi gian sau {i}/{len(texts)} doan (Vercel cat o 300 s)."
                    )
                print(
                    f"[INFO] Cho {_GEMINI_FREE_TIER_COOLDOWN_SEC}s de tranh vuot quota "
                    f"free-tier Gemini ({_GEMINI_FREE_TIER_BATCH} embedding/phut)...",
                    flush=True,
                )
                time.sleep(_GEMINI_FREE_TIER_COOLDOWN_SEC)
            all_embeddings.extend(self._embed_batch(batch))
        return all_embeddings

    @retry(
        retry=retry_if_exception_type(Exception),
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=1, min=1, max=10),
        reraise=True,
    )
    def _embed_batch(self, texts: list[str]) -> list[list[float]]:
        """1 batch <=100 text - retry ngan cho loi mang/429 le te, khong phai co che chinh de tranh quota."""
        return self._client.embed_documents(
            texts,
            batch_size=_GEMINI_FREE_TIER_BATCH,
            task_type="RETRIEVAL_DOCUMENT",
            output_dimensionality=self.dim,
        )

    @retry(
        retry=retry_if_exception_type(Exception),
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=1, min=1, max=10),
        reraise=True,
    )
    def embed_query(self, text: str) -> list[float]:
        """Embed 1 cau hoi luc tim kiem (task_type=RETRIEVAL_QUERY)."""
        return self._client.embed_query(
            text, task_type="RETRIEVAL_QUERY", output_dimensionality=self.dim
        )


@lru_cache(maxsize=1)
def get_embedding_provider() -> GeminiEmbeddingProvider:
    """Factory function - giong pattern get_llm() trong app/llm/llm_factory.py."""
    return GeminiEmbeddingProvider()


if __name__ == "__main__":
    provider = get_embedding_provider()
    q_vec = provider.embed_query("What is CortexODE?")
    print(f"[TEST] embed_query dim: {len(q_vec)}")

    d_vecs = provider.embed_documents(
        ["CortexODE is a neural ODE model.", "Another unrelated sentence."]
    )
    print(f"[TEST] embed_documents dims: {[len(v) for v in d_vecs]}")
