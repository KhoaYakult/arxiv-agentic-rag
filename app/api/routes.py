"""
app/api/routes.py
==================
Dinh nghia cac endpoint REST API cua ung dung.

Cac endpoint:
  GET    /health                  — Kiem tra server dang song (khong can API key)
  GET    /health/db               — SELECT 1 qua pool Postgres (khong can API key; Vercel
                                     cron goi hang ngay de Supabase free khong auto-pause)
  GET    /papers                  — Lay danh sach bai bao status='ready'
  POST   /upload                  — Upload PDF (<= max_upload_mb), index chay nen
                                     (BackgroundTasks), tra 202 (hoac 200 neu file da
                                     index truoc do - dedup sha256)
  POST   /papers/arxiv            — Import theo arXiv ID: server tu tai PDF tu arxiv.org
                                     (khong vuong gioi han body 4.5 MB cua Vercel), cung
                                     luong dedup/index nen nhu /upload
  GET    /papers/{id}/status      — Poll tien do xu ly sau /upload (job 'processing' >15
                                     phut bi danh dau 'failed')
  GET    /papers/{id}/summary     — Tom tat 1 bai (muc Abstract da luu luc nap bai, khong goi AI)
  GET    /library/showcase        — Bai arXiv 'ready' cho trang gioi thieu cong khai
                                     (chi can X-API-Key, khong can dang nhap; chi ten + ma)
  DELETE /papers/{id}             — Xoa paper (cascade sections/chunks/paper_cards)
  POST   /ask                     — Hoi Agent va nhan cau tra loi

Moi route tru 2 route /health* yeu cau header X-API-Key neu settings.app_api_key
khong rong (xem app/api/auth.py).

Luong xu ly /upload (Phase 2 - Postgres/Supabase):
  Request tra ve 202 NGAY sau khi luu file + tao row papers(status='processing') -
  phan cham (parse/embed/index) chay nen qua BackgroundTasks, vi Gemini
  free-tier rate-limit cooldown co the lam buoc embed mat >61s (xem
  app/indexing/embeddings.py) - block ca request se qua lau va de bi client
  timeout. Client poll GET /papers/{paper_id}/status de biet khi nao xong:
    PDF file -> (dong bo, nhanh) luu file + upsert_paper(status="processing")
             -> tra ve 202
             -> (nen) chunker.process_paper_ingestion()
             -> (nen) embeddings.get_embedding_provider().embed_documents()
             -> (nen) repository.insert_sections() + insert_chunks()
             -> (nen) set_paper_status("ready") hoac ("failed") neu loi

Event loop: parse PDF va embed_documents la ham SYNC nang (embed co the
time.sleep(61) do Gemini free-tier cooldown) - chay qua asyncio.to_thread() de
khong dong bang ca server; _index_lock cho phep moi process chi 1 job index chay
cung luc (2 job embed song song se vuot quota Gemini 100 embedding/phut).

Luong xu ly /ask:
  AskRequest -> rag_graph.ask() -> AskResponse

Phase 1 (ChromaDB + BM25 pickle, app/indexing/vector_store.py + bm25_store.py)
da bi thay the hoan toan o day va sau do xoa het khoi repo (xem
git history neu can xem lai code cu).
"""

from __future__ import annotations

import asyncio
import hashlib
import re
import uuid
import xml.etree.ElementTree as ET
from datetime import UTC, datetime, timedelta
from pathlib import Path

import asyncpg
import httpx
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Response,
    UploadFile,
    status,
)
from fastapi.responses import JSONResponse

from app.api.auth import CurrentUser, current_user, require_api_key
from app.api.paper_meta import abstract_preview, arxiv_id_of, clean_abstract
from app.api.schemas import (
    ArxivImportRequest,
    AskRequest,
    AskResponse,
    ChatMessageOut,
    ConversationResponse,
    HealthDbResponse,
    HealthResponse,
    MeResponse,
    NewConversationResponse,
    PaperInfo,
    PapersResponse,
    PaperStatusResponse,
    PaperSummary,
    PdfUrlResponse,
    QuotaInfo,
    ShowcasePaper,
    ShowcaseResponse,
    SourceChunk,
    UploadResponse,
)
from app.config import settings
from app.observability import capture_error, capture_event, flush, redact_for_request, scrub_text

# `router` la router goc (main.py include vao prefix /api/v1). /health va /health/db
# gan thang len no (cong khai); moi route con lai gan len `protected` - router con
# co dependency require_api_key, roi include vao `router`.
router = APIRouter()
protected = APIRouter(dependencies=[Depends(require_api_key), Depends(current_user)])
# Router chi can X-API-Key (khong can nguoi dang nhap): web server goi luc render trang cong khai.
keyed = APIRouter(dependencies=[Depends(require_api_key)])

SHOWCASE_MAX = 8

# ── Validate paper_id / arxiv_id ──
# paper_id do client gui duoc noi vao duong dan file (data_dir/{paper_id}.pdf) nen
# phai chan ky tu nhu "/", "\\", ".." (path traversal). Regex nay ap cho paper_id
# client tu dat luc upload.
PAPER_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
# paper_id dung de TRA CUU/XOA (path param): cho phep them dau "." vi paper import
# tu arXiv co dang "arxiv-2401.15884" (do server tao, khong phai client dat). Van chan
# "/", "\\" va ".." ; chu hoa cho phep de paper cu van truy cap duoc.
LOOKUP_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
ARXIV_ID_RE = re.compile(r"^\d{4}\.\d{4,5}(v\d+)?$")

ARXIV_PDF_URL = "https://arxiv.org/pdf/{arxiv_id}"
ARXIV_API_URL = "http://export.arxiv.org/api/query?id_list={arxiv_id}"
ARXIV_MAX_PDF_BYTES = 30 * 1024 * 1024
ARXIV_USER_AGENT = "arxiv-agentic-rag/1.0 (research RAG demo; paper import by arXiv ID)"

# Job 'processing' lau hon muc nay coi nhu da chet (function bi kill, process restart...)
# - khong ai con cap nhat row nua nen phai tu danh dau 'failed' o GET status.
STUCK_JOB_AFTER = timedelta(minutes=15)

# Moi process chi cho 1 job index chay cung luc: vua tranh vuot quota embed Gemini
# free-tier (100/phut) khi 2 nguoi upload dong thoi, vua tranh 2 lan parse layout
# (~500 MiB RAM moi lan) chong len nhau.
_index_lock = asyncio.Lock()


def validate_paper_id(paper_id: str) -> str:
    """paper_id do client dat (form field /upload): 400 neu khong khop PAPER_ID_RE."""
    if not PAPER_ID_RE.fullmatch(paper_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="paper_id khong hop le: chi dung chu thuong a-z, so, '-', '_' "
                   "(toi da 64 ky tu, ky tu dau phai la chu/so).",
        )
    return paper_id


def validate_lookup_id(paper_id: str) -> str:
    """paper_id trong URL (status/delete): 400 neu co ky tu nguy hiem (path traversal)."""
    if not LOOKUP_ID_RE.fullmatch(paper_id) or ".." in paper_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="paper_id khong hop le.",
        )
    return paper_id


def _paper_ref(paper_id: str) -> str:
    """paper_id duoc phep gui len Sentry. Id bai upload la slug cua ten file (co the co ten nguoi):
    gui "upload" va dang ky che id do trong thong diep loi cua request nay. Kiem ca dang so cua
    arXiv vi file ten "arxiv-..." cung ra slug bat dau bang "arxiv-"."""
    if paper_id.startswith("arxiv-") and ARXIV_ID_RE.fullmatch(paper_id.removeprefix("arxiv-")):
        return paper_id
    redact_for_request(paper_id)
    return "upload"


def make_paper_id(filename: str) -> str:
    """
    paper_id mac dinh: slug cua ten file (toi da 40 ky tu) + '-' + 6 ky tu hex ngau
    nhien - 2 nguoi dung upload file cung ten (vd 'paper.pdf') KHONG dam nhau.
    Luon khop PAPER_ID_RE (slug khong rong, bat dau bang chu/so).
    """
    stem = Path(filename).stem.lower()
    slug = re.sub(r"[^a-z0-9]+", "-", stem).strip("-")[:40].strip("-") or "paper"
    return f"{slug}-{uuid.uuid4().hex[:6]}"


def validate_arxiv_id(arxiv_id: str) -> str:
    """ArXiv ID kieu moi (YYMM.NNNN[N][vK]) - 400 neu khong khop."""
    arxiv_id = arxiv_id.strip()
    if not ARXIV_ID_RE.fullmatch(arxiv_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="arxiv_id khong hop le. Dinh dang dung: 'YYMM.NNNNN' (co the kem "
                   "phien ban 'vK'), vd '2401.15884' hoac '2401.15884v2'.",
        )
    return arxiv_id


def ensure_pdf(content: bytes, status_code: int = status.HTTP_400_BAD_REQUEST) -> None:
    """File that phai bat dau bang magic bytes '%PDF' - chi tin duoi .pdf la khong du."""
    if not content.startswith(b"%PDF"):
        raise HTTPException(
            status_code=status_code,
            detail="Noi dung khong phai file PDF hop le (thieu header '%PDF').",
        )


def ensure_within_time_budget(content: bytes) -> None:
    """422 paper_too_long neu bai uoc tinh qua nhieu doan de xu ly kip trong 300 s cua Vercel.

    Goi TRUOC _register_and_queue -> chua giu luot, nguoi dung khong mat luot.
    PDF khong mo duoc -> bo qua (job xu ly nhu truoc). Ham SYNC: goi qua asyncio.to_thread.
    """
    from app.ingestion.chunker import estimate_chunk_count

    est = estimate_chunk_count(content)
    if est is None:
        return
    pages, chunks = est
    if chunks > settings.max_estimated_chunks:
        capture_event("paper_too_long", pages=pages, chunks=chunks)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "paper_too_long",
                "message": (
                    f"Bai nay dai {pages} trang (uoc tinh {chunks} doan) - qua dai de xu ly. "
                    f"Hien app chi xu ly bai toi da khoang {settings.max_estimated_chunks} doan."
                ),
            },
        )


async def _check_time_budget(content: bytes) -> None:
    """ensure_within_time_budget trong thread + gui su kien truoc khi Vercel dong bang ham."""
    try:
        await asyncio.to_thread(ensure_within_time_budget, content)
    except HTTPException:
        await flush()
        raise


def enforce_upload_limit(content: bytes, max_mb: float | None = None) -> None:
    """413 neu file vuot settings.max_upload_mb (mac dinh 4.0 - Vercel cat body o 4.5 MB)."""
    limit_mb = settings.max_upload_mb if max_mb is None else max_mb
    if len(content) > int(limit_mb * 1024 * 1024):
        raise HTTPException(
            status_code=413,
            detail=f"File vuot gioi han {limit_mb:g} MB. Voi paper tren arXiv hay dung "
                   f"POST /api/v1/papers/arxiv (server tu tai PDF, khong gioi han nay).",
        )


def is_quota_error(exc: BaseException) -> bool:
    """True neu loi den tu het quota/rate limit cua nha cung cap AI (Gemini embed, Groq...).
    LangChain hay boc loi goc trong exception khac -> duyet ca __cause__/__context__."""
    seen = 0
    cur: BaseException | None = exc
    while cur is not None and seen < 5:
        name = type(cur).__name__
        text = str(cur).lower()
        if "ratelimit" in name.lower() or "resourceexhausted" in name.lower():
            return True
        # Loi SDK co the mang ma HTTP o thuoc tinh thay vi trong text.
        if getattr(cur, "status_code", None) == 429 or getattr(cur, "code", None) == 429:
            return True
        # \b429\b: khong bat nham "429" nam trong so khac (vd arXiv id 2310.04291 chua "429").
        if "resource_exhausted" in text or re.search(r"\b429\b", text) or "rate limit" in text:
            return True
        cur = cur.__cause__ or cur.__context__
        seen += 1
    return False


_PER_MINUTE_RE = re.compile(r"per minute|\((?:TPM|RPM)\)", re.IGNORECASE)


def quota_error_code(exc: BaseException) -> str:
    """Groq tra 429 cho ca gioi han theo phut lan theo ngay; doc noi dung loi (ca chuoi __cause__/__context__)."""
    seen: set[int] = set()
    cur: BaseException | None = exc
    while cur is not None and id(cur) not in seen:
        seen.add(id(cur))
        if _PER_MINUTE_RE.search(str(cur)):
            return "provider_busy"
        cur = cur.__cause__ or cur.__context__
    return "quota_exhausted"


def is_stuck(paper: dict, now: datetime | None = None) -> bool:
    """True neu paper dang 'processing' qua STUCK_JOB_AFTER ke tu created_at."""
    if paper.get("status") != "processing":
        return False
    created_at = paper.get("created_at")
    if created_at is None:
        return False
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=UTC)
    return (now or datetime.now(UTC)) - created_at > STUCK_JOB_AFTER


# ──────────────────────────────────────────────────────────────────────────────
# ENDPOINT 1: HEALTH CHECK
# ──────────────────────────────────────────────────────────────────────────────

@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Kiem tra tinh trang server",
    tags=["System"],
)
def health_check() -> HealthResponse:
    """
    Tra ve trang thai server.
    Dung de client hoac load-balancer xac nhan server dang hoat dong.
    """
    return HealthResponse(
        status="ok",
        version="1.0.0",
        message="ArXiv Agentic RAG API dang hoat dong binh thuong.",
    )


@router.get(
    "/health/db",
    response_model=HealthDbResponse,
    responses={503: {"model": HealthDbResponse, "description": "Khong ket noi duoc Postgres."}},
    summary="Kiem tra ket noi Postgres (SELECT 1)",
    tags=["System"],
)
async def health_db():
    """
    Chay `SELECT 1` qua pool Postgres. Vercel cron goi route nay moi ngay de
    Supabase free khong bi auto-pause sau ~7 ngay khong co query nao.
    """
    from app.storage import repository

    try:
        await asyncio.wait_for(repository.ping(), timeout=10)
    except Exception as e:
        # Khong tra chi tiet loi ra ngoai (co the lo host/user DB) - chi log server.
        print(f"[ERROR] /health/db that bai: {type(e).__name__}: {e}", flush=True)
        capture_error(e, "health_db", every=600)
        await flush()
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "error", "db": "unreachable"},
        )
    return HealthDbResponse(status="ok", db="ok")


# ──────────────────────────────────────────────────────────────────────────────
# ENDPOINT 2: DANH SACH BAI BAO
# ──────────────────────────────────────────────────────────────────────────────

def _can_delete(paper: dict, user: CurrentUser) -> bool:
    """Chi nguoi them bai hoac admin xoa duoc; bai cu (uploaded_by NULL) chi admin."""
    return user.is_admin or (paper.get("uploaded_by") is not None and str(paper["uploaded_by"]) == user.id)


def _quota_http(e) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail={"code": e.code, "message": "Het luot hom nay."},
    )


async def _report_global_cap(e) -> None:
    """Het tran CHUNG (ca app) thi bao cho nguoi van hanh; het luot rieng cua 1 user thi khong."""
    if e.code.startswith("global_"):
        capture_event(e.code, level="warning", every=21600)
        await flush()


@protected.get(
    "/papers",
    response_model=PapersResponse,
    summary="Lay danh sach bai bao da upload",
    tags=["Papers"],
)
async def list_papers(user: CurrentUser = Depends(current_user)) -> PapersResponse:
    """
    Tra ve danh sach tat ca bai bao da duoc upload va index thanh cong.
    Web UI dung endpoint nay de hien thi thu vien bai bao.
    """
    from app.storage import repository

    rows = await repository.list_papers()
    papers = [
        PaperInfo(
            paper_id=row["paper_id"],
            title=row["title"],
            num_chunks=row["num_chunks"],
            has_pdf=row.get("has_pdf", False),
            can_delete=_can_delete(row, user),
            arxiv_id=arxiv_id_of(row),
            arxiv_category=row.get("arxiv_category"),
            created_at=row["created_at"].isoformat() if row.get("created_at") else None,
            abstract_preview=abstract_preview(row.get("abstract_text")),
        )
        for row in rows
    ]
    return PapersResponse(papers=papers, total=len(papers))


@keyed.get(
    "/library/showcase",
    response_model=ShowcaseResponse,
    summary="Bai arXiv trong thu vien cho trang gioi thieu cong khai",
    tags=["Library"],
)
async def library_showcase() -> ShowcaseResponse:
    """Chi bai arXiv 'ready', chi ten + ma: bai nguoi dung tai PDF len khong bao gio lo ra ngoai."""
    from app.storage import repository

    papers: list[ShowcasePaper] = []
    for row in await repository.list_showcase_candidates():
        aid = arxiv_id_of(row)
        if aid:
            papers.append(ShowcasePaper(arxiv_id=aid, title=row["title"]))
        if len(papers) == SHOWCASE_MAX:
            break
    return ShowcaseResponse(papers=papers)


# ──────────────────────────────────────────────────────────────────────────────
# ENDPOINT 3: UPLOAD PDF
# ──────────────────────────────────────────────────────────────────────────────

async def _store_pdf(pdf_path: Path, paper_id: str) -> None:
    """
    Luu PDF goc len Supabase Storage SAU khi index xong (web UI can de hien PDF).
    KHONG BAO GIO raise: Storage loi thi paper van 'ready', chi khong co has_pdf -
    khung PDF tren UI se bao "khong co ban PDF goc" thay vi hong ca bai.
    """
    from app.storage import pdf_store, repository

    if not pdf_store.is_enabled():
        return
    try:
        content = await asyncio.to_thread(pdf_path.read_bytes)
        await pdf_store.upload_pdf(paper_id, content)
        await repository.set_has_pdf(paper_id, True)
    except Exception as e:
        print(f"[WARN] Khong luu duoc PDF '{paper_id}' len Storage: {e}", flush=True)
        capture_error(e, "store_pdf", level="warning", paper_id=_paper_ref(paper_id))


async def _process_and_index_paper(
    pdf_path: Path, paper_id: str, usage_event_id: int | None = None
) -> None:
    """
    Chay NEN sau khi /upload da tra response 202 - khong con request nao dang
    cho de nhan HTTPException nua, nen loi o day duoc bat lai va ghi vao
    papers.status='failed' thay vi raise (raise se chi lam crash task nen
    trong im lang, client se cho status='processing' mai mai).

    Parse + embed la ham SYNC nang -> asyncio.to_thread (neu goi thang trong
    `async def`, embed_documents() time.sleep(61) se dong bang ca event loop,
    /health va moi request khac treo theo). _index_lock: xem comment o dau file.
    """
    import time

    from app.storage import quota, repository

    # Ngan sach tinh tu luc job bat dau (ke ca thoi gian cho _index_lock): Vercel cat ca
    # lan goi ham o 300 s, het ngan sach thi dung gon (failed + hoan luot) thay vi bi cat.
    deadline = time.monotonic() + settings.job_budget_sec
    chunks: list = []
    paper_ref = _paper_ref(paper_id)
    try:
        async with _index_lock:
            from app.ingestion.chunker import process_paper_ingestion

            # Khong dung cache JSON cua Phase 1 (load_chunks_from_file) - cache do
            # chi luu ChildChunk, khong luu ParentSection, se mat du lieu sections
            # can cho insert_sections() ben duoi. Parse lai moi lan upload.
            sections, chunks = await asyncio.to_thread(
                process_paper_ingestion, pdf_path, paper_id=paper_id
            )

            from app.indexing.embeddings import JobDeadlineExceeded, get_embedding_provider

            if time.monotonic() > deadline:
                raise JobDeadlineExceeded("Tach PDF da dung het ngan sach thoi gian.")
            provider = get_embedding_provider()
            embeddings = await asyncio.to_thread(
                provider.embed_documents, [c.text for c in chunks], deadline=deadline
            )

        section_pk_map = await repository.insert_sections(paper_id, sections)
        await repository.insert_chunks(paper_id, chunks, embeddings, section_pk_map)
        await repository.set_paper_status(paper_id, status="ready", num_chunks=len(chunks))
        await _store_pdf(pdf_path, paper_id)
    except Exception as e:
        print(f"[ERROR] Xu ly nen paper_id='{paper_id}' that bai: {e}", flush=True)
        try:
            await repository.set_paper_status(paper_id, status="failed")
        except Exception as e2:
            # DB cung hong -> khong lam gi them duoc; GET status se tu danh dau
            # 'failed' sau STUCK_JOB_AFTER.
            print(f"[ERROR] Khong ghi duoc status='failed' cho '{paper_id}': {e2}", flush=True)
            capture_error(e2, "ingest_bookkeeping", paper_id=paper_ref)
        try:
            await quota.finish(usage_event_id, ok=False)
        except Exception as e3:
            # Khong de loi ghi usage che loi goc.
            print(f"[ERROR] Khong ghi duoc usage 'failed' cho '{paper_id}': {e3}", flush=True)
            capture_error(e3, "ingest_bookkeeping", paper_id=paper_ref)

        # Bao loi SAU khi da ghi 'failed' + hoan luot: phan bao loi khong duoc chan 2 viec do.
        from app.indexing.embeddings import JobDeadlineExceeded

        pages = max((c.page_num or 0 for c in chunks), default=0)
        if isinstance(e, JobDeadlineExceeded):
            capture_event("ingest_deadline", level="warning", paper_id=paper_ref, pages=pages, chunks=len(chunks))
        else:
            capture_error(e, "ingest", paper_id=paper_ref, pages=pages, chunks=len(chunks))
        await flush()
        return

    # Index thanh cong -> chot luot ingest. Loi ghi so sach KHONG duoc lam bai
    # da 'ready' thanh 'failed', nen nam ngoai khoi try chinh va chi log.
    try:
        await quota.finish(usage_event_id, ok=True)
    except Exception as e4:
        print(f"[WARN] Khong ghi duoc usage 'ok' cho '{paper_id}': {e4}", flush=True)
        capture_error(e4, "ingest_bookkeeping", paper_id=paper_ref)
    await flush()  # gui not canh bao cua _store_pdf / ghi usage


def _should_reuse_by_hash(existing: dict | None) -> bool:
    """
    Quyet dinh co tai su dung paper da index truoc do (cung file_hash) hay
    khong, thay vi parse+embed lai tu dau (ton quota Gemini free-tier).
    Chi tai su dung khi paper cu da 'ready' - neu dang 'processing' (hiem,
    race condition) hoac 'failed' (lan truoc loi giua chung), coi nhu chua
    co gi dang tin cay de tai su dung, xu ly nhu 1 upload moi binh thuong.
    """
    return existing is not None and existing["status"] == "ready"


def _should_clear_stale_hash(existing: dict | None) -> bool:
    """
    True neu tim thay 1 paper cu cung file_hash nhung KHONG the tai su dung
    (_should_reuse_by_hash tra False phia tren) - tuc paper do dang
    'processing' hoac da 'failed'. Paper do van dang "giu" claim tren cot
    `papers.file_hash UNIQUE` (db/schema.sql dat UNIQUE nay cho TOAN BANG,
    khong scope rieng theo status='ready'), nen phai go claim cu truoc khi
    ghi row moi cung file_hash o nhanh fresh-upload ben duoi - neu khong
    upsert_paper() se nem asyncpg.exceptions.UniqueViolationError (bug tim
    thay khi review Task 3: 'fresh upload' fallback crash 500 thay vi thanh
    cong).
    """
    return existing is not None and not _should_reuse_by_hash(existing)


async def _register_and_queue(
    background_tasks: BackgroundTasks,
    response: Response,
    *,
    content: bytes,
    paper_id: str,
    title: str,
    filename: str,
    user: CurrentUser,
    reimport_foreign: bool = False,
    authors: str | None = None,
    arxiv_id: str | None = None,
    arxiv_category: str | None = None,
) -> UploadResponse:
    """
    Phan dung chung cua /upload va /papers/arxiv (content da validate xong):
    dedup theo sha256 -> chan ghi de paper cua nguoi khac -> go claim file_hash cu neu can
    -> luu file -> upsert paper (status='processing') -> xep job index chay nen. Tra 200
    (paper cu 'ready') hoac 202 (job moi) qua `response.status_code` + UploadResponse.

    paper_id da ton tai (khac voi trung file_hash): chi chu bai hoac admin duoc ghi de, nguoi
    khac nhan 409 (khong ton luot). Ngoai le: arXiv (reimport_foreign=True) - paper_id
    'arxiv-<id>' co dinh theo id nen ai cung duoc import lai bai failed/ket, nhung uploaded_by
    cu van giu nguyen. authors/arxiv_id/arxiv_category (chi bai arXiv) duoc luu cung row papers.
    """
    from app.storage import repository

    paper_ref = _paper_ref(paper_id)
    if paper_ref == "upload":
        redact_for_request(title, filename)  # ten file cua nguoi dung: loi DB co the chep lai
    file_hash = hashlib.sha256(content).hexdigest()

    existing = await repository.get_paper_by_hash(file_hash)
    if _should_reuse_by_hash(existing):
        response.status_code = status.HTTP_200_OK
        return UploadResponse(
            paper_id=existing["paper_id"],
            title=existing["title"],
            status="ready",
            num_chunks=existing["num_chunks"],
            message=f"File nay da duoc upload va index truoc do "
                    f"(paper_id='{existing['paper_id']}'). Khong xu ly lai de "
                    f"tiet kiem quota Gemini free-tier.",
        )

    # paper_id da co row (khong tai su dung duoc theo hash): upsert_paper se GHI DE row do
    # (status='processing', file_hash...), nen chi chu bai / admin duoc di tiep. Kiem TRUOC
    # khi reserve luot de bi chan khong ton quota. Chi dat uploaded_by khi row moi, cua chinh
    # minh, hoac row cu (NULL) ma admin nhan; con lai de None -> SQL COALESCE giu chu cu.
    existing_by_id = await repository.get_paper(paper_id)
    owner_to_set: str | None = user.id
    if existing_by_id is not None:
        owner = existing_by_id.get("uploaded_by")
        is_owner = owner is not None and str(owner) == user.id
        if not (is_owner or user.is_admin or reimport_foreign):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "conflict",
                    "message": "paper_id nay da co nguoi khac them. Hay mo bai co san trong thu vien.",
                },
            )
        if not (is_owner or (owner is None and user.is_admin)):
            owner_to_set = None

    # Bai moi that su ton quota Gemini -> tru luot "ingest" cua user (bai da co
    # o nhanh tren thi mien phi). Reserve TRUOC khi go claim file_hash de user het
    # luot khong lam mat claim cua row khac. Luot nay duoc chot ok/failed o job nen.
    from app.storage import quota

    try:
        usage_event_id = await quota.reserve(user.id, "ingest", is_admin=user.is_admin)
    except quota.QuotaExceeded as e:
        await _report_global_cap(e)
        raise _quota_http(e)

    # Tu day toi luc xep job nen: BAT KY loi nao cung hoan lai luot (finish failed)
    # roi raise lai nguyen loi - khong de event ket o 'running'.
    try:
        if _should_clear_stale_hash(existing):
            # Paper cu cung file_hash dang 'processing'/'failed' - go claim cu
            # tren cot file_hash truoc khi ghi row moi cung file_hash ben duoi,
            # neu khong se dam vao UniqueViolationError (schema.sql UNIQUE toan
            # bang, khong rieng status='ready').
            await repository.clear_stale_file_hash(existing["paper_id"])

        # ── Luu file PDF vao thu muc data/, dat ten theo paper_id (KHONG phai
        # ten file goc) - 2 paper_id khac nhau upload file trung ten se KHONG
        # con ghi de len nhau tren disk nhu truoc (bug that: da lam mat 1 file
        # PDF mau that trong luc test tinh nang DELETE) ──
        pdf_path = settings.data_dir / f"{paper_id}.pdf"
        try:
            pdf_path.parent.mkdir(parents=True, exist_ok=True)
            pdf_path.write_bytes(content)
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Loi khi luu file: {e}",
            )

        try:
            await repository.upsert_paper(
                paper_id=paper_id,
                title=title,
                filename=filename,
                file_hash=file_hash,
                status="processing",
                uploaded_by=owner_to_set,
                authors=authors,
                arxiv_id=arxiv_id,
                arxiv_category=arxiv_category,
            )
        except asyncpg.exceptions.UniqueViolationError:
            # Phong ngua da co _should_clear_stale_hash() phia tren, truong hop
            # nay chi con xay ra do race condition that (2 request dung file_hash
            # gan nhau). Xoa file PDF vua ghi de khong mo côi tren dia (cung
            # nguyen tac voi khoi except ben tren cho loi ghi file) - dung de lai
            # file khong co paper row nao tro toi, dung y het bug #12.
            pdf_path.unlink(missing_ok=True)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Loi: file_hash bi trung luc ghi paper moi (rat co the do "
                        "2 request gan nhau cung upload 1 file). Vui long thu lai.",
            )
    except BaseException:
        try:
            await quota.finish(usage_event_id, ok=False)
        except Exception as e2:
            # Khong de loi hoan luot che loi goc.
            print(f"[ERROR] Khong hoan duoc luot ingest {usage_event_id}: {e2}", flush=True)
            capture_error(e2, "ingest_bookkeeping", paper_id=paper_ref)
            await flush()
        raise
    background_tasks.add_task(_process_and_index_paper, pdf_path, paper_id, usage_event_id)

    return UploadResponse(
        paper_id=paper_id,
        title=title,
        status="processing",
        num_chunks=0,
        message="Da nhan file, dang parse + embed + index nen. "
                f"Goi GET /papers/{paper_id}/status de kiem tra tien do.",
    )


@protected.post(
    "/upload",
    response_model=UploadResponse,
    status_code=status.HTTP_202_ACCEPTED,
    responses={
        200: {
            "model": UploadResponse,
            "description": "File (theo sha256) da duoc index truoc do - tra ve "
                           "paper cu (paper_id goc, status='ready'), khong xu ly lai.",
        },
        202: {
            "description": "Da nhan file moi, status='processing' - parse/embed/"
                           "index chay nen, poll GET /papers/{paper_id}/status.",
        },
        400: {"description": "Khong phai PDF (.pdf + header %PDF) hoac paper_id sai dinh dang."},
        413: {"description": "File vuot max_upload_mb - dung POST /papers/arxiv."},
    },
    summary="Upload file PDF bai bao, index chay nen",
    tags=["Papers"],
)
async def upload_paper(
    background_tasks: BackgroundTasks,
    response: Response,
    file: UploadFile = File(..., description="File PDF bai bao can upload."),
    paper_id: str | None = Form(
        default=None,
        description="ID tuy chinh (a-z, 0-9, '-', '_', toi da 64 ky tu) - CHI ADMIN; nguoi khac "
                    "bi bo qua. Neu bo trong, tu dong tao tu ten file + 6 ky tu ngau nhien.",
    ),
    user: CurrentUser = Depends(current_user),
) -> UploadResponse:
    """
    Upload 1 file PDF (toi da `max_upload_mb`, mac dinh 4 MB). Neu noi dung file
    (theo sha256) da duoc index thanh cong truoc do (bat ky paper_id nao), tra ve
    luon thong tin paper cu, KHONG parse+embed lai (tiet kiem quota Gemini
    free-tier) - xem _should_reuse_by_hash.
    Nguoc lai: luu file + tao paper (status="processing") roi tra ve 202 NGAY -
    parse/embed/index chay nen (co the mat hang chuc giay do Gemini free-tier
    rate-limit cooldown, xem app/indexing/embeddings.py). Goi
    GET /papers/{paper_id}/status de biet khi nao xong.
    """
    # ── Validate file ──
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Chi chap nhan file PDF (.pdf).",
        )

    # Chi admin duoc chon paper_id. Nguoi thuong: bo qua form field, luon dung id tu sinh
    # (id do client chon la vector chiem/ghi de paper cua nguoi khac).
    if paper_id and user.is_admin:
        validate_paper_id(paper_id)
    else:
        paper_id = None

    # Doc toi da limit+1 byte: du de biet file co vuot gioi han hay khong ma khong
    # nap ca file khong lo vao RAM.
    max_bytes = int(settings.max_upload_mb * 1024 * 1024)
    content = await file.read(max_bytes + 1)
    enforce_upload_limit(content)
    ensure_pdf(content)
    await _check_time_budget(content)

    return await _register_and_queue(
        background_tasks,
        response,
        content=content,
        paper_id=paper_id or make_paper_id(file.filename),
        title=Path(file.filename).stem,
        filename=file.filename,
        user=user,
    )


# ──────────────────────────────────────────────────────────────────────────────
# ENDPOINT 3a: IMPORT THEO ARXIV ID
# ──────────────────────────────────────────────────────────────────────────────

async def _download_arxiv_pdf(arxiv_id: str) -> bytes:
    """Tai PDF tu arxiv.org (stream, cat o ARXIV_MAX_PDF_BYTES). Loi mang -> 502/504."""
    url = ARXIV_PDF_URL.format(arxiv_id=arxiv_id)
    headers = {"User-Agent": ARXIV_USER_AGENT}
    try:
        async with asyncio.timeout(60):
            async with httpx.AsyncClient(
                timeout=30, follow_redirects=True, headers=headers
            ) as client, client.stream("GET", url) as r:
                if r.status_code == 404:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail=f"Khong tim thay bai bao arXiv '{arxiv_id}'.",
                    )
                if r.status_code != 200:
                    raise HTTPException(
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        detail=f"arxiv.org tra ve HTTP {r.status_code}.",
                    )
                buf = bytearray()
                async for chunk in r.aiter_bytes():
                    buf.extend(chunk)
                    if len(buf) > ARXIV_MAX_PDF_BYTES:
                        raise HTTPException(
                            status_code=413,
                            detail=f"PDF tren arXiv vuot {ARXIV_MAX_PDF_BYTES // (1024 * 1024)} MB.",
                        )
                return bytes(buf)
    except TimeoutError:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Tai PDF tu arxiv.org qua thoi gian cho.",
        )
    except httpx.HTTPError as e:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Khong tai duoc PDF tu arxiv.org: {type(e).__name__}.",
        )


def parse_arxiv_title(xml_text: str) -> str | None:
    """Rut <title> cua entry dau tien trong Atom feed cua arXiv API; None neu khong co."""
    ns = {"a": "http://www.w3.org/2005/Atom"}
    entry = ET.fromstring(xml_text).find("a:entry", ns)
    if entry is None:
        return None
    title = entry.findtext("a:title", default="", namespaces=ns)
    title = " ".join(title.split())  # gop xuong dong/khoang trang thua trong title
    return title or None


def parse_arxiv_authors(xml_text: str) -> str | None:
    """Ten tac gia cua entry dau tien, noi bang ', '; None neu khong co entry/tac gia."""
    ns = {"a": "http://www.w3.org/2005/Atom"}
    entry = ET.fromstring(xml_text).find("a:entry", ns)
    if entry is None:
        return None
    names = [" ".join((a.findtext("a:name", default="", namespaces=ns)).split()) for a in entry.findall("a:author", ns)]
    names = [n for n in names if n]
    return ", ".join(names) or None


def parse_arxiv_category(xml_text: str) -> str | None:
    """Chu de chinh (arxiv:primary_category) cua entry dau tien; None neu khong co."""
    ns = {"a": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}
    entry = ET.fromstring(xml_text).find("a:entry", ns)
    if entry is None:
        return None
    node = entry.find("arxiv:primary_category", ns)
    term = (node.get("term") or "").strip() if node is not None else ""
    return term or None


async def _fetch_arxiv_meta(arxiv_id: str) -> tuple[str, str | None, str | None]:
    """Best-effort: (title, authors, category) tu arXiv API; loi bat ky -> (arxiv_id, None, None)."""
    try:
        async with httpx.AsyncClient(
            timeout=10, follow_redirects=True, headers={"User-Agent": ARXIV_USER_AGENT}
        ) as client:
            r = await client.get(ARXIV_API_URL.format(arxiv_id=arxiv_id))
            r.raise_for_status()
        return parse_arxiv_title(r.text) or arxiv_id, parse_arxiv_authors(r.text), parse_arxiv_category(r.text)
    except Exception as e:
        print(f"[WARN] Khong lay duoc metadata arXiv '{arxiv_id}': {type(e).__name__}", flush=True)
        return arxiv_id, None, None


@protected.post(
    "/papers/arxiv",
    response_model=UploadResponse,
    status_code=status.HTTP_202_ACCEPTED,
    responses={
        200: {"model": UploadResponse, "description": "Paper da index truoc do - khong xu ly lai."},
        202: {"description": "Da tai PDF, status='processing' - poll GET /papers/{paper_id}/status."},
        400: {"description": "arxiv_id sai dinh dang."},
        404: {"description": "arXiv khong co bai bao nay."},
        502: {"description": "Khong tai duoc PDF tu arxiv.org."},
    },
    summary="Import bai bao theo arXiv ID, index chay nen",
    tags=["Papers"],
)
async def import_arxiv_paper(
    body: ArxivImportRequest,
    background_tasks: BackgroundTasks,
    response: Response,
    user: CurrentUser = Depends(current_user),
) -> UploadResponse:
    """
    Server tu tai PDF tu `https://arxiv.org/pdf/<id>` (toi da 30 MB) roi di tiep
    luong nhu /upload (dedup sha256 -> index nen). Cach nay vuot gioi han body
    4.5 MB cua Vercel. paper_id = 'arxiv-<id>' (co dinh theo id nen import lai
    cung bai khong tao ban trung).
    """
    from app.storage import repository

    arxiv_id = validate_arxiv_id(body.arxiv_id)
    paper_id = f"arxiv-{arxiv_id}"

    # Da co paper nay roi thi khong can cham arxiv.org: 'ready' -> 200; dang
    # 'processing' (chua ket) -> tra lai 202 ma khong xep them job thu hai.
    existing = await repository.get_paper(paper_id)
    if existing is not None and existing["status"] == "ready":
        response.status_code = status.HTTP_200_OK
        return UploadResponse(
            paper_id=paper_id,
            title=existing["title"],
            status="ready",
            num_chunks=existing["num_chunks"],
            message=f"Bai bao arXiv {arxiv_id} da duoc index truoc do.",
        )
    if existing is not None and existing["status"] == "processing" and not is_stuck(existing):
        return UploadResponse(
            paper_id=paper_id,
            title=existing["title"],
            status="processing",
            num_chunks=0,
            message=f"Bai bao arXiv {arxiv_id} dang duoc xu ly. "
                    f"Goi GET /papers/{paper_id}/status de kiem tra tien do.",
        )

    content = await _download_arxiv_pdf(arxiv_id)
    ensure_pdf(content, status_code=status.HTTP_502_BAD_GATEWAY)
    await _check_time_budget(content)
    title, authors, category = await _fetch_arxiv_meta(arxiv_id)

    return await _register_and_queue(
        background_tasks,
        response,
        content=content,
        paper_id=paper_id,
        title=title,
        filename=f"{arxiv_id}.pdf",
        user=user,
        reimport_foreign=True,
        authors=authors,
        arxiv_id=arxiv_id,
        arxiv_category=category,
    )


# ──────────────────────────────────────────────────────────────────────────────
# ENDPOINT 3b: TRANG THAI XU LY 1 PAPER (poll sau /upload)
# ──────────────────────────────────────────────────────────────────────────────

@protected.get(
    "/papers/{paper_id}/status",
    response_model=PaperStatusResponse,
    summary="Kiem tra tien do xu ly 1 paper sau khi upload",
    tags=["Papers"],
)
async def get_paper_status(paper_id: str) -> PaperStatusResponse:
    """Client poll endpoint nay sau /upload cho den khi status='ready' (hoac
    'failed'). Khac /papers (chi liet ke paper 'ready') - endpoint nay tra ve
    ca paper dang 'processing'/'failed' vi client can biet chinh xac paper
    do dang o trang thai nao.

    Job 'processing' qua 15 phut (STUCK_JOB_AFTER) coi nhu da chet - function bi
    kill giua chung (vd Vercel het maxDuration) se khong bao gio cap nhat row nua
    - nen duoc danh dau 'failed' tai day de client khong cho mai mai."""
    from app.storage import repository

    validate_lookup_id(paper_id)
    paper = await repository.get_paper(paper_id)
    if paper is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Khong tim thay paper_id='{paper_id}'.",
        )
    if is_stuck(paper):
        await repository.set_paper_status(paper_id, status="failed")
        paper = {**paper, "status": "failed"}
    return PaperStatusResponse(
        paper_id=paper["paper_id"],
        title=paper["title"],
        status=paper["status"],
        num_chunks=paper["num_chunks"],
        has_pdf=paper.get("has_pdf", False),
    )


@protected.get(
    "/papers/{paper_id}/summary",
    response_model=PaperSummary,
    summary="Tom tat 1 bai (muc Abstract da luu luc nap bai)",
    tags=["Papers"],
)
async def paper_summary(paper_id: str) -> PaperSummary:
    """Khong goi AI: abstract lay tu bang sections; parser khong tach duoc -> abstract=None."""
    from app.storage import repository

    validate_lookup_id(paper_id)
    paper = await repository.get_paper(paper_id)
    if paper is None or paper["status"] != "ready":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "not_found", "message": "Khong tim thay bai bao."},
        )
    return PaperSummary(
        paper_id=paper["paper_id"],
        title=paper["title"],
        authors=paper.get("authors"),
        num_pages=paper.get("num_pages"),
        arxiv_id=arxiv_id_of(paper),
        abstract=clean_abstract(await repository.get_abstract_text(paper_id)),
    )


@protected.get(
    "/papers/{paper_id}/pdf-url",
    response_model=PdfUrlResponse,
    summary="Signed URL de xem PDF goc",
    tags=["Papers"],
    responses={
        404: {"description": "Khong co paper, paper khong co PDF, hoac Storage chua cau hinh."},
        502: {"description": "Supabase Storage loi."},
    },
)
async def get_pdf_url(paper_id: str) -> PdfUrlResponse:
    """
    Tra signed URL (het han sau 1 gio) de trinh duyet tai PDF thang tu Supabase
    Storage - PDF khong di qua API vi Vercel cat response > 4.5 MB.
    """
    from app.storage import pdf_store, repository

    validate_lookup_id(paper_id)
    paper = await repository.get_paper(paper_id)
    if paper is None or not paper.get("has_pdf") or not pdf_store.is_enabled():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bai nay khong co ban PDF goc.",
        )
    try:
        url = await pdf_store.signed_url(paper_id)
    except Exception as e:
        print(f"[ERROR] Khong tao duoc signed URL cho '{paper_id}': {e}", flush=True)
        capture_error(e, "pdf_url", every=600, paper_id=_paper_ref(paper_id))
        await flush()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Khong lay duoc link PDF tu Storage.",
        )
    return PdfUrlResponse(url=url, expires_in=pdf_store.SIGNED_URL_TTL)


# ──────────────────────────────────────────────────────────────────────────────
# ENDPOINT 3c: XOA 1 PAPER
# ──────────────────────────────────────────────────────────────────────────────

@protected.delete(
    "/papers/{paper_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Xoa 1 paper va toan bo du lieu lien quan",
    tags=["Papers"],
)
async def delete_paper(paper_id: str, user: CurrentUser = Depends(current_user)) -> None:
    """
    Xoa 1 paper khoi Postgres - `sections`/`chunks`/`paper_cards` tu dong bi
    xoa theo qua `ON DELETE CASCADE` (db/schema.sql), khong can xoa tay tung
    bang. File PDF goc tren disk cung duoc xoa neu con ton tai.

    Neu goi trong luc paper dang o trang thai 'processing' (background task
    cua /upload chua xong): task nen se tiep tuc chay nhung insert_sections/
    insert_chunks se that bai vi FK paper_id khong con - _process_and_index_paper()
    da bat loi nay va goi set_paper_status() (khong lam gi vi row da mat), khong
    crash task nen.
    """
    from app.storage import repository

    validate_lookup_id(paper_id)  # paper_id duoc noi vao duong dan file de unlink
    paper = await repository.get_paper(paper_id)
    if paper is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Khong tim thay paper_id='{paper_id}'.",
        )

    from app.storage import accounts

    if not _can_delete(paper, user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "forbidden", "message": "Chi nguoi them bai hoac admin moi xoa duoc."},
        )
    await accounts.delete_checkpoints(await accounts.thread_ids_for_paper(paper_id))
    await repository.delete_paper(paper_id)  # threads + chat_messages xoa theo (CASCADE)

    from app.storage import pdf_store

    if pdf_store.is_enabled():
        try:
            await pdf_store.delete_pdf(paper_id)
        except Exception as e:
            # Row da xoa -> object mo coi chi ton dung luong, khong anh huong nguoi dung.
            print(f"[WARN] Khong xoa duoc PDF '{paper_id}' tren Storage: {e}", flush=True)
            capture_error(e, "delete_pdf", level="warning", paper_id=_paper_ref(paper_id))
            await flush()

    pdf_path = settings.data_dir / f"{paper_id}.pdf"
    if pdf_path.exists():
        pdf_path.unlink()


# ──────────────────────────────────────────────────────────────────────────────
# ENDPOINT 4: ASK — Hoi Agent
# ──────────────────────────────────────────────────────────────────────────────

@protected.post(
    "/ask",
    response_model=AskResponse,
    summary="Hoi Agent ve noi dung bai bao",
    tags=["Chat"],
)
async def ask_agent(body: AskRequest, user: CurrentUser = Depends(current_user)) -> AskResponse:
    """
    Gui cau hoi toi LangGraph RAG Agent va nhan cau tra loi.

    - `thread_id` do server cap; phai thuoc ve nguoi dang nhap va dung bai bao nay.
    - Neu `thread_id` la None, server tao cuoc tro chuyen moi.
    - Tru 1 luot hoi trong ngay; loi AI -> hoan luot. Cau hoi + tra loi duoc luu phia server.
    """
    from app.agent.rag_graph import ask
    from app.storage import accounts, quota, repository

    # Dang ky ngay tu dau: loi ve sau co the keo theo loi goc (__context__) co chua cau hoi.
    redact_for_request(body.question)
    paper_ref = _paper_ref(body.paper_id)
    paper = await repository.get_paper(body.paper_id)
    if paper is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Khong tim thay paper_id='{body.paper_id}'. "
                   f"Vui long upload bai bao truoc.",
        )

    if body.thread_id:
        thread = await accounts.get_thread(body.thread_id)
        if thread is None or thread["user_id"] != user.id or thread["paper_id"] != body.paper_id:
            # Khong noi "cua nguoi khac" de khong lo thread_id ton tai.
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "not_found", "message": "Khong tim thay cuoc tro chuyen."},
            )

    try:
        usage_event_id = await quota.reserve(user.id, "ask", is_admin=user.is_admin)
    except quota.QuotaExceeded as e:
        await _report_global_cap(e)
        raise _quota_http(e)

    try:
        thread_id = body.thread_id or await accounts.create_thread(user.id, body.paper_id)
        result = await ask(question=body.question, paper_id=body.paper_id, thread_id=thread_id)
    except Exception as e:
        print(f"[ERROR] /ask paper_id='{body.paper_id}': {type(e).__name__}: {scrub_text(str(e))}", flush=True)
        try:
            await quota.finish(usage_event_id, ok=False)
        except Exception as e2:
            # Hoan luot loi khong duoc che mat loi goc.
            print(f"[WARN] Khong hoan duoc luot hoi: {type(e2).__name__}: {scrub_text(str(e2))}", flush=True)
            capture_error(e2, "ask_bookkeeping_refund", user_id=user.id, every=60)
        if is_quota_error(e):
            capture_event("ai_provider_quota", level="warning", every=600, code=quota_error_code(e))
        else:
            capture_error(e, "ask", user_id=user.id, redact=(body.question,), every=60, paper_id=paper_ref)
        await flush()
        if is_quota_error(e):
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={"code": quota_error_code(e), "message": "Dich vu AI dang qua tai."},
            )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Loi Agent.",
        )

    messages = result.get("messages", [])
    answer = messages[-1].content if messages else "Khong co cau tra loi."
    sources = [
        SourceChunk(
            chunk_id=chunk.get("chunk_id", "unknown"),
            section=chunk.get("parent_section_name", "Unknown section"),
            content_preview=chunk.get("text", "")[:150],
            page_num=chunk.get("page_num"),
            text=chunk.get("text", ""),
        )
        for chunk in result.get("retrieved_chunks", [])
    ]

    # Agent da tra loi xong: loi ghi so sach (luu tin nhan, chot luot) khong duoc bien cau tra loi thanh loi.
    bookkeeping_failed = False
    try:
        await accounts.add_exchange(thread_id, body.question, answer, [s.model_dump() for s in sources])
    except Exception as e:
        redact_for_request(answer)  # loi Postgres co the chep lai dong dang ghi
        print(f"[WARN] Khong luu duoc tin nhan thread '{thread_id}': {type(e).__name__}: {scrub_text(str(e))}", flush=True)
        capture_error(e, "ask_bookkeeping_save", user_id=user.id, every=60)
        bookkeeping_failed = True
    try:
        await quota.finish(usage_event_id, ok=True)
    except Exception as e:
        print(f"[WARN] Khong chot duoc luot hoi '{thread_id}': {type(e).__name__}: {scrub_text(str(e))}", flush=True)
        capture_error(e, "ask_bookkeeping_finish", user_id=user.id, every=60)
        bookkeeping_failed = True
    if bookkeeping_failed:
        await flush()

    return AskResponse(
        answer=answer,
        thread_id=thread_id,
        grade=result.get("grade", "yes"),
        rewrite_count=result.get("rewrite_count", 0),
        sources=sources,
    )


# ──────────────────────────────────────────────────────────────────────────────
# HOI THOAI, TAI KHOAN
# ──────────────────────────────────────────────────────────────────────────────

@protected.get("/papers/{paper_id}/conversation", response_model=ConversationResponse, tags=["Chat"],
               summary="Cuoc tro chuyen hien tai cua nguoi dang nhap voi 1 bai")
async def get_conversation(paper_id: str, user: CurrentUser = Depends(current_user)) -> ConversationResponse:
    from app.storage import accounts

    validate_lookup_id(paper_id)
    thread_id = await accounts.current_thread(user.id, paper_id)
    messages = await accounts.list_messages(thread_id) if thread_id else []
    return ConversationResponse(thread_id=thread_id, messages=[ChatMessageOut(**m) for m in messages])


@protected.post("/papers/{paper_id}/conversation", response_model=NewConversationResponse, tags=["Chat"],
                summary="Bat dau cuoc tro chuyen moi (cuoc cu giu lai, khong hien)")
async def new_conversation(paper_id: str, user: CurrentUser = Depends(current_user)) -> NewConversationResponse:
    from app.storage import accounts, repository

    validate_lookup_id(paper_id)
    if await repository.get_paper(paper_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail={"code": "not_found", "message": "Khong tim thay bai bao."})
    return NewConversationResponse(thread_id=await accounts.create_thread(user.id, paper_id))


@protected.get("/me", response_model=MeResponse, tags=["Account"], summary="Tai khoan + luot con lai hom nay")
async def get_me(user: CurrentUser = Depends(current_user)) -> MeResponse:
    from app.storage import quota

    q = await quota.status_for(user.id, is_admin=user.is_admin)
    return MeResponse(email=user.email, name=user.name, avatar_url=user.avatar_url, is_admin=user.is_admin, quota=QuotaInfo(**q))


async def _delete_auth_user(user_id: str) -> None:
    """Xoa user trong Supabase Auth (Admin API, khoa service_role - cung header voi pdf_store.py)."""
    base, key = settings.supabase_url.rstrip("/"), settings.supabase_service_role_key
    if not base or not key:
        raise HTTPException(status_code=503, detail={"code": "backend_down", "message": "Chua cau hinh Supabase."})
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.delete(f"{base}/auth/v1/admin/users/{user_id}",
                                    headers={"Authorization": f"Bearer {key}", "apikey": key})
    except httpx.HTTPError as e:
        capture_event("delete_auth_user_failed", level="error", error=type(e).__name__)
        await flush()
        raise HTTPException(status_code=502, detail={"code": "server_error", "message": "Khong goi duoc Supabase."})
    if r.status_code not in (200, 204, 404):
        print(f"[ERROR] Xoa user Supabase that bai: HTTP {r.status_code}", flush=True)
        capture_event("delete_auth_user_failed", level="error", status=r.status_code)
        await flush()
        raise HTTPException(status_code=502, detail={"code": "server_error", "message": "Khong xoa duoc tai khoan."})


@protected.delete("/me", status_code=status.HTTP_204_NO_CONTENT, tags=["Account"], summary="Xoa tai khoan cua toi")
async def delete_me(user: CurrentUser = Depends(current_user)) -> None:
    """Xoa Supabase Auth TRUOC (that bai -> khong xoa gi), roi checkpoint + users (CASCADE threads/tin nhan; usage_events giu lai, user_id = NULL)."""
    from app.storage import accounts

    await _delete_auth_user(user.id)
    await accounts.delete_checkpoints(await accounts.thread_ids_for_user(user.id))
    await accounts.delete_user(user.id)


# Dang ky cac route can API key vao router goc (phai dat SAU khi da khai bao het route).
router.include_router(protected)
router.include_router(keyed)
