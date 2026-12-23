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
    r"gsk_\w+|AIza[\w-]+|sb_\w+|eyJ[\w-]+\.[\w-]+\.[\w-]*|postgres(?:ql)?://\S+|[\w.+-]+@[\w-]+\.[\w.-]+"
)
# Cau hoi dang xu ly: loi cua nha cung cap co the nhac lai nguyen van cau hoi.
_redact: ContextVar[tuple[str, ...]] = ContextVar("sentry_redact", default=())
_last_sent: dict[str, float] = {}


def scrub_text(text: str) -> str:
    """Che cau hoi, khoa, chuoi ket noi, email; cat ngan."""
    for secret in _redact.get():
        # Ca dang JSON (\\u1ec7...): loi HTTP hay chep lai body da ma hoa.
        for form in (secret, json.dumps(secret)[1:-1]):
            if form:
                text = text.replace(form, "[an]")
    text = _SECRET_RE.sub("[an]", text)
    return text if len(text) <= MAX_TEXT else text[:MAX_TEXT] + "..."


def before_send(event: dict, hint: dict) -> dict:
    for exc in (event.get("exception") or {}).get("values") or []:
        if exc.get("value"):
            exc["value"] = scrub_text(str(exc["value"]))
    if event.get("message"):
        event["message"] = scrub_text(str(event["message"]))
    event.pop("breadcrumbs", None)
    event.pop("extra", None)
    request = event.get("request")
    if request:
        url = str(request.get("url", "")).split("?")[0]
        event["request"] = {"method": request.get("method"), "url": url}
    return event


def init_sentry(transport=None) -> bool:
    """Goi 1 lan khi khoi dong. False = tat (khong co DSN)."""
    if not settings.sentry_dsn:
        return False
    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=os.environ.get("VERCEL_ENV") or "local",
        release=(os.environ.get("VERCEL_GIT_COMMIT_SHA") or "")[:7] or None,
        server_name="api",
        data_collection=DATA_COLLECTION,
        max_breadcrumbs=0,
        send_client_reports=False,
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
    return True


def _enabled() -> bool:
    return bool(settings.sentry_dsn) and sentry_sdk.get_client().is_active()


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
    token = _redact.set(redact)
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
    """Vercel dong bang ham ngay sau khi tra loi -> phai gui xong truoc. flush() cua SDK la SYNC."""
    if _enabled():
        await asyncio.to_thread(sentry_sdk.flush, FLUSH_SEC)
