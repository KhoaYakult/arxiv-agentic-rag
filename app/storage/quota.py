"""
app/storage/quota.py
====================
Phase 2.6: dem luot hoi (ask) va them bai moi (ingest) theo NGAY GIO VIET NAM.

- Ngay = 0h..24h gio VN (UTC+7 co dinh; Viet Nam khong doi gio mua he). Khong dung zoneinfo vi
  may Vercel co the thieu du lieu mui gio.
- reserve(): trong 1 transaction, khoa pg_advisory_xact_lock theo loai (ask/ingest) roi dem va chen
  dong 'running'. Khoa nay chan ca vuot quota rieng (nhieu tab) lan vuot tran chung (nhieu nguoi).
- finish(ok=False) = tra luot (dong 'failed' khong duoc dem).
- Dong 'running' qua STALE_RUNNING (ham Vercel bi cat giua chung) khong duoc dem.
- Admin: khong bi chan, nhung luot van tinh vao tran chung.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta, timezone
from typing import Literal

from app.config import settings
from app.storage import repository

Kind = Literal["ask", "ingest"]
VN_TZ = timezone(timedelta(hours=7))
STALE_RUNNING = timedelta(minutes=20)  # nap 1 bai 600 doan mat ~6 phut, them vai lan thu lai
_LOCK_KEYS = {"ask": 260401, "ingest": 260402}

_COUNT_SQL = """
SELECT count(*) FILTER (WHERE user_id = $1) AS mine, count(*) AS total
FROM usage_events
WHERE kind = $2 AND created_at >= $3
  AND (status = 'ok' OR (status = 'running' AND created_at > $4))
"""


class QuotaExceeded(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def day_start(now: datetime) -> datetime:
    local = now.astimezone(VN_TZ)
    return local.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)


def next_reset(now: datetime) -> datetime:
    return day_start(now) + timedelta(days=1)


def _limits(kind: Kind) -> tuple[int, int]:
    if kind == "ask":
        return settings.free_asks_per_day, settings.global_asks_per_day
    return settings.free_ingests_per_day, settings.global_ingests_per_day


async def reserve(user_id: str, kind: Kind, *, is_admin: bool, now: datetime | None = None) -> int:
    now = now or datetime.now(UTC)
    per_user, global_cap = _limits(kind)
    pool = await repository.get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await conn.execute("SELECT pg_advisory_xact_lock($1)", _LOCK_KEYS[kind])
        row = await conn.fetchrow(_COUNT_SQL, user_id, kind, day_start(now), now - STALE_RUNNING)
        if not is_admin:
            if row["mine"] >= per_user:
                raise QuotaExceeded(f"{kind}_quota")
            if row["total"] >= global_cap:
                raise QuotaExceeded(f"global_{kind}_quota")
        return await conn.fetchval(
            "INSERT INTO usage_events (user_id, kind, status, created_at) VALUES ($1, $2, 'running', $3) RETURNING id",
            user_id, kind, now,
        )


async def finish(event_id: int | None, ok: bool) -> None:
    if event_id is None:
        return
    pool = await repository.get_pool()
    await pool.execute("UPDATE usage_events SET status = $2 WHERE id = $1", event_id, "ok" if ok else "failed")


async def is_running(event_id: int) -> bool:
    """Luot nay con dang chay? False = da chot ok/failed (tin hang doi bi giao lai)."""
    pool = await repository.get_pool()
    return await pool.fetchval("SELECT status = 'running' FROM usage_events WHERE id = $1", event_id) or False


async def status_for(user_id: str, *, is_admin: bool, now: datetime | None = None) -> dict:
    now = now or datetime.now(UTC)
    pool = await repository.get_pool()
    out: dict = {"resets_at": next_reset(now)}
    for kind in ("ask", "ingest"):
        per_user, cap = _limits(kind)
        row = await pool.fetchrow(_COUNT_SQL, user_id, kind, day_start(now), now - STALE_RUNNING)
        out[f"{kind}s_limit"] = per_user
        out[f"{kind}s_left"] = None if is_admin else max(0, min(per_user - row["mine"], cap - row["total"]))
    return out
