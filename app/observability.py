"""
app/observability.py
====================
Bao loi len Sentry (production lop 1, phan A). SENTRY_DSN rong = tat han (may dev, test).

RIENG TU: sentry-sdk 3 mac dinh gui ca body (cau hoi), cookie, IP va bien cuc bo (co the chua
khoa API). DATA_COLLECTION tat het; before_send loc not thong diep loi.
"""

import asyncio
import json
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from contextvars import ContextVar

import sentry_sdk
from sentry_sdk.integrations.argv import ArgvIntegration
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.starlette import StarletteIntegration

from app.config import settings

_OFF = {"mode": "off"}
DATA_COLLECTION = {
    "user_info": False,
    "cookies": _OFF,
    "http_headers": {"request": _OFF},
    "http_bodies": [],
    "url_query_params": _OFF,
    "gen_ai": {"inputs": False, "outputs": False},
    "mcp": {"inputs": False, "outputs": False},
    "graphql": {"document": False, "variables": False},
    "database_query_data": False,
    "queues": False,
    "stack_frame_variables": False,
    "frame_context_lines": 0,
}

MAX_TEXT = 300
FLUSH_SEC = 2.0
_SECRET_RE = re.compile(
    r"gsk_\w+|AIza[\w-]+|sb_\w+|hf_\w+|eyJ[\w-]+\.[\w-]+\.[\w-]*|postgres(?:ql)?://\S+|[\w.+-]+@[\w-]+\.[\w.-]+"
)
# Gia tri khoa that cua settings: loi cua SDK nha cung cap (vd Cohere) co the chep nguyen gia tri,
# khong co tien to nen regex khong bat duoc. Bo qua gia tri rong hoac ngan hon 8 ky tu.
_SECRET_FIELDS = (
    "groq_api_key", "gemini_api_key", "cohere_api_key", "hf_token",
    "app_api_key", "supabase_service_role_key", "database_url",
)
# Chuoi can che cua request dang xu ly (cau hoi, cau tra loi, id bai upload): loi cua nha cung cap
# co the nhac lai nguyen van.
_redact: ContextVar[tuple[str, ...]] = ContextVar("sentry_redact", default=())
_last_sent: dict[str, float] = {}
_on = False  # True khi init_sentry() thanh cong; False = moi ham capture/flush la no-op
_UNHANDLED_TEXT = "[an: xem log Vercel]"
# Thread rieng cho flush: Sentry treo khong duoc chiem pool mac dinh (embed, rerank, kiem JWT dung no).
_flush_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="sentry-flush")


def redact_for_request(*texts: str) -> None:
    """Dang ky chuoi can che cho PHAN CON LAI cua request hien tai: moi lan bao loi (ke ca loi goc
    bi keo theo qua __context__) va scrub_text khi in log. Moi request co context rieng."""
    _redact.set(_redact.get() + tuple(t for t in texts if t))


def _forms(s: str) -> list[str]:
    """Cac dang cua chuoi co the xuat hien trong loi: nguyen ban, JSON (co/khong \\u escape), repr.
    Dang dai hon duoc thay truoc de khong de lai manh."""
    forms = {s, json.dumps(s)[1:-1], json.dumps(s, ensure_ascii=False)[1:-1], repr(s)[1:-1]}
    return sorted((f for f in forms if f), key=len, reverse=True)


def scrub_text(text: str) -> str:
    """Che cau hoi va chuoi da dang ky, khoa, chuoi ket noi, email; cat ngan.

    Tim moi doan can che tren chuoi GOC roi moi thay: thay tung loai noi tiep nhau thi cau hoi
    ngan (vd "e") cat vun khoa, con thay khoa truoc thi cau hoi chua email khong con khop.
    """
    needles = [form for question in _redact.get() for form in _forms(question)]
    for field in _SECRET_FIELDS:
        value = getattr(settings, field, "") or ""
        if len(value) >= 8:
            needles += _forms(value)
    spans = [m.span() for m in _SECRET_RE.finditer(text)]
    for needle in needles:
        start = text.find(needle)
        while start >= 0:
            spans.append((start, start + len(needle)))
            start = text.find(needle, start + 1)
    text = _mask(text, spans)
    return text if len(text) <= MAX_TEXT else text[:MAX_TEXT] + "..."


def _mask(text: str, spans: list[tuple[int, int]]) -> str:
    """Thay cac doan [start, end) bang [an]; doan chong hoac ke nhau gop lam mot."""
    merged: list[list[int]] = []
    for start, end in sorted(spans):
        if merged and start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    out, last = [], 0
    for start, end in merged:
        out += [text[last:start], "[an]"]
        last = end
    return "".join(out) + text[last:]


def _has_where(event: dict) -> bool:
    """Su kien do capture_error/capture_event bao (co tag where) hay do integration tu bat (loi khong bao truoc)."""
    return "where" in (event.get("tags") or {})


def before_send(event: dict, hint: dict) -> dict:
    if _has_where(event):
        for exc in (event.get("exception") or {}).get("values") or []:
            if exc.get("value"):
                exc["value"] = scrub_text(str(exc["value"]))
    else:
        # Loi khong qua capture_error: khong co danh sach cau hoi de che. Pydantic hay echo input,
        # nen bo han noi dung loi, giu loai loi va stack trace.
        for exc in (event.get("exception") or {}).get("values") or []:
            exc["value"] = _UNHANDLED_TEXT
    if event.get("message"):
        event["message"] = scrub_text(str(event["message"]))
    if (event.get("transaction_info") or {}).get("source") == "url":
        # Loi xay ra truoc khi khop route: ten transaction la URL that (co id)
        event.pop("transaction", None)
        event.pop("transaction_info", None)
    event.pop("breadcrumbs", None)
    event.pop("extra", None)
    request = event.get("request")
    if request:
        # Bo URL vi co id; mau route da nam o transaction
        event["request"] = {"method": request.get("method")}
    return event


def init_sentry(transport=None) -> bool:
    """Goi 1 lan khi khoi dong. False = tat (khong co DSN, hoac DSN sai: khong lam sap API)."""
    global _on
    _on = False
    if not settings.sentry_dsn:
        return False
    try:
        _init_client(transport)
    except Exception as e:
        # Chi in loai loi, KHONG in DSN (DSN la bi mat)
        print(f"[WARN] Tat Sentry: khoi dong that bai ({type(e).__name__})", flush=True)
        return False
    _on = True
    return True


def _init_client(transport) -> None:
    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=os.environ.get("VERCEL_ENV") or "local",
        release=(os.environ.get("VERCEL_GIT_COMMIT_SHA") or "")[:7] or None,
        server_name="api",
        data_collection=DATA_COLLECTION,
        max_breadcrumbs=0,
        send_client_reports=False,
        # Chi bao loi, khong gui phien (session) cho moi request thanh cong
        auto_session_tracking=False,
        trace_propagation_targets=[],
        # Khong tu gan LangChain/Cohere/asyncpg... : cac tich hop do doc prompt va cau SQL.
        auto_enabling_integrations=False,
        disabled_integrations=[ArgvIntegration()],
        # HTTPException 5xx do code chu dong tra ve da duoc capture_error() bao kem loi goc.
        integrations=[
            StarletteIntegration(failed_request_status_codes=set()),
            FastApiIntegration(failed_request_status_codes=set()),
        ],
        before_send=before_send,
        transport=transport,
    )


def _enabled() -> bool:
    return _on and sentry_sdk.get_client().is_active()


def _throttled(key: str, every: float) -> bool:
    """True = vua gui trong `every` giay (theo tung instance). Chan 1 su co lap lai dot het 5.000 loi/thang."""
    now = time.monotonic()
    if every and now - _last_sent.get(key, -every) < every:
        return True
    _last_sent[key] = now
    return False


def capture_error(
    exc: BaseException, where: str, *, user_id: str | None = None,
    redact: tuple[str, ...] = (), every: float = 0, level: str = "error", **data,
) -> None:
    """Bao 1 loi da bi `except` nuot. KHONG BAO GIO raise."""
    _capture(where, user_id, redact, every, level, data, exc=exc)


def capture_event(
    name: str, *, level: str = "info", user_id: str | None = None, every: float = 0, **data,
) -> None:
    """Bao 1 su kien khong phai loi code (bai qua dai, het tran chung...). KHONG BAO GIO raise."""
    _capture(name, user_id, (), every, level, data)


def _capture(where, user_id, redact, every, level, data, exc=None) -> None:
    if not _enabled() or _throttled(where, every):
        return
    token = _redact.set(_redact.get() + redact)
    try:
        with sentry_sdk.new_scope() as scope:
            scope.set_tag("where", where)
            scope.set_level(level)
            if user_id:
                scope.set_user({"id": user_id})
            if data:
                scope.set_context("chi_tiet", data)
            if exc is not None:
                sentry_sdk.capture_exception(exc)
            else:
                scope.fingerprint = [where]
                sentry_sdk.capture_message(where, level)
    except Exception as e:
        print(f"[WARN] Khong bao duoc Sentry: {type(e).__name__}", flush=True)
    finally:
        _redact.reset(token)


async def flush() -> None:
    """Vercel dong bang ham ngay sau khi tra loi -> phai gui xong truoc. flush() cua SDK la SYNC.
    Cho toi da FLUSH_SEC + 0.5 s. KHONG BAO GIO raise."""
    if not _enabled():
        return
    try:
        done = asyncio.get_running_loop().run_in_executor(_flush_pool, sentry_sdk.flush, FLUSH_SEC)
        # Het gio thi wait_for huy luot con xep hang -> Sentry treo khong lam flush don lai
        await asyncio.wait_for(done, FLUSH_SEC + 0.5)
    except Exception as e:
        print(f"[WARN] Khong flush duoc Sentry: {type(e).__name__}", flush=True)
