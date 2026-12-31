"""
app/api/schemas.py
==================
Dinh nghia cau truc du lieu (Schema) cho toan bo API.

Pydantic tu dong:
  - Validate kieu du lieu (int, str, list...) khi nhan request.
  - Serialize Python object -> JSON khi tra response.
  - Sinh tai lieu Swagger UI tu cac model nay.

Quy tac dat ten:
  - *Request : Du lieu CLIENT gui len server.
  - *Response: Du lieu SERVER tra ve cho client.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, SecretStr

# ──────────────────────────────────────────────────────────────────────────────
# UPLOAD PAPER
# ──────────────────────────────────────────────────────────────────────────────

class UploadResponse(BaseModel):
    """
    Ket qua ngay sau khi nhan file PDF (KHONG cho parse+embed+index xong roi
    moi tra ve - viec do chay nen qua BackgroundTasks vi co the mat >61s do
    Gemini free-tier rate-limit cooldown, xem app/indexing/embeddings.py).
    Goi GET /papers/{paper_id}/status de biet khi nao xu ly xong.
    """

    paper_id: str = Field(
        description="ID duy nhat cua bai bao (slug tu ten file PDF)."
    )
    title: str = Field(
        description="Ten bai bao (lay tu ten file PDF)."
    )
    status: Literal["processing", "ready", "failed"] = Field(
        description="'processing' (HTTP 202) khi la file moi - viec index chay nen; "
                    "'ready' (HTTP 200) khi file da duoc index truoc do (dedup sha256)."
    )
    num_chunks: int = Field(
        default=0,
        description="0 khi 'processing' (chua biet cho den khi xu ly nen xong); "
                    "so chunk that cua paper cu khi 'ready' (dedup).",
    )
    message: str = Field(
        description="Thong bao ket qua xu ly."
    )


class ArxivImportRequest(BaseModel):
    """Body cua POST /papers/arxiv - server tu tai PDF tu arxiv.org (khong qua body
    request, nen khong vuong gioi han 4.5 MB cua Vercel)."""

    arxiv_id: str = Field(
        description="ArXiv ID dang YYMM.NNNNN, co the kem phien ban (vd '2401.15884' hoac '2401.15884v2').",
        examples=["2401.15884"],
    )


# ──────────────────────────────────────────────────────────────────────────────
# ASK — Goi Agent de tra loi cau hoi
# ──────────────────────────────────────────────────────────────────────────────

class AskRequest(BaseModel):
    """Du lieu client gui len khi hoi mot cau hoi."""

    question: str = Field(
        min_length=3,
        max_length=1000,
        description="Cau hoi cua nguoi dung (tieng Anh hoac tieng Viet).",
        examples=["What is CortexODE?"],
    )
    paper_id: str = Field(
        description="paper_id cua bai bao muon hoi (nhan duoc sau khi upload).",
        examples=["cortex_ode_2023"],
    )
    thread_id: str | None = Field(
        default=None,
        pattern=r"^[0-9a-f-]{36}$",
        description=(
            "thread_id do server cap (POST /papers/{id}/conversation hoac lan /ask dau). "
            "None -> server tao moi."
        ),
        examples=["11111111-1111-1111-1111-111111111111"],
    )


class SourceChunk(BaseModel):
    """Thong tin 1 doan van ban nguon duoc Agent su dung de tra loi."""

    chunk_id: str = Field(description="ID duy nhat cua chunk.")
    section: str = Field(description="Ten section trong bai bao.")
    content_preview: str = Field(description="100 ky tu dau cua noi dung chunk.")
    page_num: int | None = Field(
        default=None,
        description="Trang PDF chua chunk nay. None neu parser khong xac dinh duoc trang.",
    )
    text: str = Field(default="", description="Toan van chunk (<= ~800 ky tu) - web UI dung de to dung doan trong PDF.")


class AskResponse(BaseModel):
    """Ket qua tra loi tu Agent."""

    answer: str = Field(description="Cau tra loi da duoc tong hop boi LLM.")
    thread_id: str = Field(description="Thread ID cua phien hoi thoai hien tai.")
    grade: Literal["yes", "no"] = Field(
        description="LLM tu danh gia tai lieu co du de tra loi khong (yes/no)."
    )
    rewrite_count: int = Field(
        description="So lan Agent da phai viet lai cau hoi de tim kiem tot hon."
    )
    sources: list[SourceChunk] = Field(
        default_factory=list,
        description="Danh sach cac doan van ban nguon duoc Agent su dung.",
    )


# ──────────────────────────────────────────────────────────────────────────────
# PAPERS — Danh sach bai bao da duoc index
# ──────────────────────────────────────────────────────────────────────────────

class PaperInfo(BaseModel):
    """Thong tin tom tat cua 1 bai bao da duoc index."""

    paper_id: str = Field(description="ID duy nhat cua bai bao.")
    title: str = Field(description="Ten bai bao (lay tu ten file PDF).")
    num_chunks: int = Field(description="So luong chunks da duoc index.")
    has_pdf: bool = Field(default=False, description="Co ban PDF goc tren Storage de xem khong.")
    can_delete: bool = Field(default=False, description="Nguoi dang dang nhap xoa duoc bai nay khong (nguoi them bai hoac admin).")
    arxiv_id: str | None = Field(default=None, description="Ma arXiv neu la bai arXiv.")
    arxiv_category: str | None = Field(default=None, description="Chu de chinh arXiv (vd 'cs.CL'); None neu la bai tai len.")
    created_at: str | None = Field(default=None, description="Thoi diem them bai (ISO 8601).")
    abstract_preview: str | None = Field(default=None, description="Mot dong tom tat tu muc Abstract; None neu parser khong tach duoc.")


class PapersResponse(BaseModel):
    """Danh sach tat ca bai bao da duoc xu ly va index."""

    papers: list[PaperInfo] = Field(
        default_factory=list,
        description="Danh sach cac bai bao da upload.",
    )
    total: int = Field(description="Tong so bai bao.")


class PaperSummary(BaseModel):
    """Thong tin hien o bang tom tat cua trang thu vien."""

    paper_id: str
    title: str
    authors: str | None = None
    num_pages: int | None = None
    arxiv_id: str | None = None
    abstract: str | None = Field(default=None, description="Muc Abstract da lam sach; None neu parser khong tach duoc.")


class ShowcasePaper(BaseModel):
    arxiv_id: str
    title: str


class ShowcaseResponse(BaseModel):
    """Bai arXiv 'ready' cho trang gioi thieu cong khai (chi ten + ma)."""

    papers: list[ShowcasePaper] = Field(default_factory=list)


class PaperStatusResponse(BaseModel):
    """Trang thai xu ly cua 1 bai bao - dung de client poll sau khi /upload."""

    paper_id: str = Field(description="ID duy nhat cua bai bao.")
    title: str = Field(description="Ten bai bao.")
    status: Literal["processing", "ready", "failed"] = Field(
        description="'processing' = dang parse/embed/index nen; "
                    "'ready' = da xong, hoi duoc; 'failed' = loi, xem log server."
    )
    num_chunks: int = Field(
        description="Tong so chunk cua bai (0 = chua doc xong PDF)."
    )
    chunks_done: int | None = Field(
        default=None, description="So chunk da co vector, de ve tien do. Chi co khi status='processing'."
    )
    has_pdf: bool = Field(default=False, description="Co ban PDF goc tren Storage de xem khong.")


class PdfUrlResponse(BaseModel):
    """Signed URL tam thoi de trinh duyet tai PDF goc thang tu Supabase Storage."""

    url: str = Field(description="URL tuyet doi, het han sau expires_in giay.")
    expires_in: int = Field(description="So giay URL con hieu luc.")


# ──────────────────────────────────────────────────────────────────────────────
# HEALTH CHECK
# ──────────────────────────────────────────────────────────────────────────────

class HealthResponse(BaseModel):
    """Ket qua kiem tra tinh trang server."""

    status: Literal["ok", "error"] = Field(description="Trang thai server.")
    version: str = Field(default="1.0.0", description="Phien ban API.")
    message: str = Field(description="Thong bao.")


class HealthDbResponse(BaseModel):
    """Ket qua GET /health/db - kiem tra ket noi Postgres that (SELECT 1)."""

    status: Literal["ok", "error"] = Field(description="Trang thai tong.")
    db: Literal["ok", "unreachable"] = Field(description="Trang thai ket noi Postgres.")


# ──────────────────────────────────────────────────────────────────────────────
# PHASE 2.6 — HOI THOAI + TAI KHOAN
# ──────────────────────────────────────────────────────────────────────────────

class ChatMessageOut(BaseModel):
    id: int
    role: Literal["user", "assistant"]
    content: str = Field(description="Cau tra loi giu nguyen marker [n].")
    sources: list[SourceChunk] = Field(default_factory=list)
    created_at: datetime


class ConversationResponse(BaseModel):
    thread_id: str | None = Field(description="Cuoc tro chuyen hien tai cua nguoi dang nhap voi bai nay; None neu chua co.")
    messages: list[ChatMessageOut] = Field(default_factory=list)


class NewConversationResponse(BaseModel):
    thread_id: str


class QuotaInfo(BaseModel):
    asks_left: int | None = Field(description="None = khong gioi han (admin).")
    asks_limit: int
    ingests_left: int | None
    ingests_limit: int
    resets_at: datetime = Field(description="0 gio ngay mai theo gio Viet Nam (UTC).")


class OwnKeyInfo(BaseModel):
    last4: str = Field(description="4 ky tu cuoi cua khoa, de nguoi dung nhan ra.")


class SaveKeyRequest(BaseModel):
    # SecretStr: in object ra log chi thay '**********'
    key: SecretStr


class MeResponse(BaseModel):
    email: str
    name: str | None = None
    avatar_url: str | None = None
    is_admin: bool
    quota: QuotaInfo
    own_keys_enabled: bool = Field(default=False, description="Server co bat tinh nang khoa rieng khong.")
    groq_key: OwnKeyInfo | None = Field(default=None, description="None = chua gan khoa Groq rieng.")
