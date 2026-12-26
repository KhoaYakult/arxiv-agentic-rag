"""
app/indexing/reranker.py
=========================
Module Re-ranking (Xếp hạng lại) giai đoạn 2 của Hybrid Retrieval.
Nhận vào Top-20 kết quả từ Hybrid Search, trả về Top-5 chính xác nhất.

Trên production là một chuỗi: Cohere -> Jina -> giữ thứ tự RRF. Bên nào lỗi hoặc hết lượt thì
nghỉ một lúc và bên sau thay, nên rerank hỏng không bao giờ làm hỏng câu trả lời. Cohere đứng
đầu vì lượt miễn phí được làm mới mỗi tháng, còn token của Jina chỉ tặng một lần (chất lượng đo
2026-12-26 ngang nhau: 36/42 và 38/42 câu có đáp án trong top 5, không rerank 25/42).

Các chế độ (mode = bậc đầu tiên):
  - "cohere" / "jina"  : có COHERE_API_KEY / JINA_API_KEY trong .env
  - Local CrossEncoder : Fallback offline dùng cross-encoder/ms-marco-MiniLM-L-6-v2
                         (~85MB, tối ưu chạy trên CPU i3) - cần sentence-transformers
                         (chỉ có trong requirements-dev.txt)
  - Disabled           : Không có key nào VÀ không cài sentence-transformers
                         (vd bản deploy Vercel slim) -> trả top_k đầu theo thứ tự RRF
"""

import importlib.util
import sys
import time
from pathlib import Path

import httpx

# Tự động thêm thư mục gốc dự án vào sys.path khi chạy file trực tiếp
BASE_DIR = Path(__file__).resolve().parent.parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from app.config import settings
from app.observability import capture_event

_URLS = {
    "cohere": "https://api.cohere.com/v2/rerank",
    "jina": "https://api.jina.ai/v1/rerank",
}
TIMEOUT_SEC = 10
# Ben vua loi thi nghi bao lau (theo tung instance): loi tam thoi (qua 10 luot/phut, 5xx, mang) nghi ngan;
# het luot thang hoac khoa hong thi thu lai som cung vo ich.
REST_SHORT_SEC = 60
REST_LONG_SEC = 3600

# Test gan httpx.MockTransport vao day; None = mang that.
_transport: httpx.BaseTransport | None = None


class RerankError(Exception):
    """Mot ben rerank khong tra duoc ket qua. Khong mang theo chu cua ho (co the chep lai cau hoi)."""

    def __init__(self, reason: str, status: int | None = None, rest_sec: float = REST_SHORT_SEC):
        super().__init__(reason)
        self.reason, self.status, self.rest_sec = reason, status, rest_sec


# ──────────────────────────────────────────────────────────────────────────────
# RERANKER MANAGER
# ──────────────────────────────────────────────────────────────────────────────

def _local_model_available() -> bool:
    """True neu import duoc sentence_transformers (khong import that - chi do tim spec,
    tranh keo torch vao RAM khi chi hoi 'co hay khong')."""
    try:
        return importlib.util.find_spec("sentence_transformers") is not None
    except (ImportError, ValueError):
        return False


class RerankerManager:
    """
    Quản lý việc Re-ranking kết quả tìm kiếm:
      - "cohere" / "jina" : Gọi API, bên lỗi thì chuyển bên kế, cuối cùng giữ thứ tự RRF
      - "local"    : Dùng CrossEncoder offline (ms-marco-MiniLM-L-6-v2)
      - "disabled" : Không có model nào -> giữ nguyên thứ tự RRF, cắt top_k
    Tự động lựa chọn chế độ dựa trên cấu hình trong .env.
    """

    # Tên model CrossEncoder nhẹ nhất, tối ưu cho CPU
    LOCAL_CROSS_ENCODER_MODEL = "cross-encoder/ms-marco-MiniLM-L-6-v2"

    def __init__(self):
        self._cross_encoder = None  # Lazy load: chỉ khởi tạo khi cần dùng lần đầu
        self._http: httpx.Client | None = None  # Lazy: tạo 1 lần, tái sử dụng kết nối
        self._rest_until: dict[str, float] = {}
        # (bên, model, khoá) theo thứ tự ưu tiên; bên không có khoá thì không có trong chuỗi
        self._chain = [(name, model, key.strip()) for name, model, key in (
            ("cohere", settings.cohere_rerank_model, settings.cohere_api_key),
            ("jina", settings.jina_rerank_model, settings.jina_api_key),
        ) if key.strip()]

        if self._chain:
            self.mode = self._chain[0][0]
            print(f"[INFO] Reranker: {' -> '.join(c[0] for c in self._chain)} -> RRF", flush=True)
        elif not _local_model_available():
            self.mode = "disabled"
            print(
                "[WARN] Reranking DISABLED: khong co COHERE_API_KEY/JINA_API_KEY va khong cai "
                "sentence-transformers - tra ve top_k theo thu tu RRF, chat luong "
                "retrieval giam. Dat COHERE_API_KEY de bat lai.",
                flush=True,
            )
        else:
            self.mode = "local"
            print(f"[INFO] Reranker mode: Local CrossEncoder ({self.LOCAL_CROSS_ENCODER_MODEL})", flush=True)

    def _get_cross_encoder(self):
        """
        Lazy initialization: chỉ load CrossEncoder khi hàm rerank được gọi lần đầu.
        Tránh load model ngay khi import module (gây crash module-level trên Windows).
        """
        if self._cross_encoder is None:
            from sentence_transformers import CrossEncoder
            print(f"[INFO] Khoi tao CrossEncoder: {self.LOCAL_CROSS_ENCODER_MODEL}...", flush=True)
            self._cross_encoder = CrossEncoder(
                self.LOCAL_CROSS_ENCODER_MODEL,
                max_length=512,      # Giới hạn token để tránh tràn RAM trên CPU
            )
            print("[SUCCESS] CrossEncoder san sang.", flush=True)
        return self._cross_encoder

    def rerank(
        self,
        query: str,
        candidates: list[dict],
        top_k: int = 5,
    ) -> list[dict]:
        """
        Re-rank danh sách candidates theo mức độ liên quan với câu hỏi.

        Args:
            query: Câu hỏi gốc của người dùng.
            candidates: Danh sách kết quả từ Hybrid Search (list[dict] có key "text").
                        Mỗi item phải có ít nhất các key: text, chunk_id, paper_id,
                        parent_section_name, is_table.
            top_k: Số lượng kết quả tốt nhất cần trả về sau khi rerank.

        Returns:
            list[dict]: Danh sách kết quả đã được sắp xếp lại, kèm thêm
                        "rerank_rank" và "rerank_score".
        """
        if not candidates:
            print("[NOTICE] Danh sach candidates rong, khong co gi de rerank.", flush=True)
            return []

        if self._chain:
            return self._rerank_chain(query, candidates, top_k)
        if self.mode == "disabled":
            return self._rerank_passthrough(candidates, top_k)
        return self._rerank_local(query, candidates, top_k)

    def _rerank_passthrough(self, candidates: list[dict], top_k: int) -> list[dict]:
        """
        Khong co model rerank: giu nguyen thu tu RRF (candidates da duoc sap theo
        do lien quan giam dan boi hybrid_search), chi them rerank_rank. Khong co
        rerank_score vi khong co diem that su de bao cao.
        """
        results = []
        for rank, candidate in enumerate(candidates[:top_k], 1):
            item = candidate.copy()
            item["rerank_rank"] = rank
            results.append(item)
        return results

    def _rerank_local(
        self, query: str, candidates: list[dict], top_k: int
    ) -> list[dict]:
        """
        Re-rank offline dùng CrossEncoder: đưa từng cặp (query, document) vào model
        để dự đoán điểm liên quan. Chính xác hơn Bi-Encoder nhưng chậm hơn.
        """
        model = self._get_cross_encoder()

        # Khong tu cat text theo ky tu o day: CrossEncoder(max_length=512) da tu
        # truncate theo TOKEN o tang tokenizer. Cat truoc theo 512 KY TU (nhu ban
        # cu) lam mat ~60-70% mot chunk 800 ky tu truoc khi model kip thay.
        pairs = [[query, c["text"]] for c in candidates]

        print(f"[INFO] CrossEncoder dang cham diem {len(pairs)} candidates...", flush=True)
        scores = model.predict(pairs, show_progress_bar=False)

        # Khong mutate list/dict cua caller: lam viec tren ban sao.
        scored = [
            {**candidate, "rerank_score": float(score)}
            for candidate, score in zip(candidates, scores, strict=True)
        ]

        # Sắp xếp theo rerank_score giảm dần (cao hơn = liên quan hơn)
        scored.sort(key=lambda x: x["rerank_score"], reverse=True)

        # Gán lại thứ hạng sau khi rerank và trả về top_k
        results = []
        for rank, item in enumerate(scored[:top_k], 1):
            item["rerank_rank"] = rank
            results.append(item)

        return results

    def _rerank_chain(self, query: str, candidates: list[dict], top_k: int) -> list[dict]:
        """Thử lần lượt từng bên. settings.rerank_fallback=False (khi chạy eval) thì ném lỗi thay vì
        đổi bên: số đo không được trộn hai model mà không ai biết."""
        for provider, model, key in self._chain:
            if settings.rerank_fallback and time.monotonic() < self._rest_until.get(provider, 0):
                continue
            try:
                return self._rerank_api(provider, model, key, query, candidates, top_k)
            except RerankError as e:
                if not settings.rerank_fallback:
                    raise
                self._rest_until[provider] = time.monotonic() + e.rest_sec
                print(f"[WARN] Rerank {provider} that bai ({e.reason}), nghi {e.rest_sec} s", flush=True)
                capture_event(f"rerank_{provider}_failed", level="warning", every=3600,
                              reason=e.reason, status=e.status, rest_sec=e.rest_sec)
        print("[WARN] Khong ben rerank nao dung duoc - giu thu tu RRF.", flush=True)
        return self._rerank_passthrough(candidates, top_k)

    def _rerank_api(
        self, provider: str, model: str, key: str, query: str, candidates: list[dict], top_k: int
    ) -> list[dict]:
        """Gọi 1 bên. Cohere và Jina nhận cùng dạng request và trả cùng dạng `results`."""
        if self._http is None:
            self._http = httpx.Client(timeout=TIMEOUT_SEC, transport=_transport)
        body = {
            "model": model,
            "query": query,
            "documents": [c["text"][:2048] for c in candidates],
            "top_n": top_k,
        }
        if provider == "jina":
            body["return_documents"] = False
        try:
            r = self._http.post(_URLS[provider], json=body, headers={"Authorization": f"Bearer {key}"})
        except (httpx.HTTPError, ValueError) as e:
            raise RerankError(type(e).__name__) from None
        if r.status_code != 200:
            # Cohere goi thu: "... 1000 API calls / month" (het thang) khac "... 10 API calls / minute"
            used_up = r.status_code in (401, 402, 403) or (r.status_code == 429 and "month" in r.text.lower())
            raise RerankError(f"HTTP {r.status_code}", r.status_code, REST_LONG_SEC if used_up else REST_SHORT_SEC)
        try:
            ranked = [(int(x["index"]), float(x["relevance_score"])) for x in r.json()["results"]]
        except (ValueError, KeyError, TypeError):
            raise RerankError("ket qua sai dang", 200) from None
        if not ranked or any(not 0 <= i < len(candidates) for i, _ in ranked):
            raise RerankError("ket qua sai dang", 200)
        return [
            {**candidates[i], "rerank_rank": rank, "rerank_score": score}
            for rank, (i, score) in enumerate(ranked[:top_k], 1)
        ]


# ──────────────────────────────────────────────────────────────────────────────
# SINGLETON - dung chung cho moi request (khong tao lai manager/ket noi HTTP/
# CrossEncoder moi lan retrieve)
# ──────────────────────────────────────────────────────────────────────────────

_reranker: RerankerManager | None = None


def get_reranker() -> RerankerManager:
    """Lazy module-level singleton cua RerankerManager."""
    global _reranker
    if _reranker is None:
        _reranker = RerankerManager()
    return _reranker
