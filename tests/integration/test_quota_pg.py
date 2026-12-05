"""Integration test quota tren Postgres that (pgtest)."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.config import settings
from app.storage import accounts, quota, repository
from tests.integration.conftest import run

NOW = datetime(2026, 12, 5, 3, 0, tzinfo=UTC)  # 10:00 sang gio VN


async def _user(email="a@x.com") -> str:
    uid = str(uuid.uuid4())
    await accounts.touch_user(uid, email, None, None, allow_create=True)
    return uid


@pytest.fixture(autouse=True)
def _limits(monkeypatch):
    monkeypatch.setattr(settings, "free_asks_per_day", 3)
    monkeypatch.setattr(settings, "global_asks_per_day", 5)
    monkeypatch.setattr(settings, "free_ingests_per_day", 1)
    monkeypatch.setattr(settings, "global_ingests_per_day", 5)


def test_user_limit_then_quota_exceeded():
    async def scenario():
        u = await _user()
        for _ in range(3):
            await quota.finish(await quota.reserve(u, "ask", is_admin=False, now=NOW), ok=True)
        with pytest.raises(quota.QuotaExceeded) as e:
            await quota.reserve(u, "ask", is_admin=False, now=NOW)
        return e.value.code

    assert run(scenario) == "ask_quota"


def test_failed_attempt_is_refunded():
    async def scenario():
        u = await _user()
        for _ in range(3):
            await quota.finish(await quota.reserve(u, "ask", is_admin=False, now=NOW), ok=False)
        return await quota.reserve(u, "ask", is_admin=False, now=NOW)

    assert isinstance(run(scenario), int)


def test_global_cap_blocks_other_users_but_not_admin():
    async def scenario():
        users = [await _user(f"u{i}@x.com") for i in range(3)]
        for u in users[:2]:
            for _ in range(2):
                await quota.reserve(u, "ask", is_admin=False, now=NOW)
        await quota.reserve(users[2], "ask", is_admin=False, now=NOW)  # tong = 5 = tran
        with pytest.raises(quota.QuotaExceeded) as e:
            await quota.reserve(users[2], "ask", is_admin=False, now=NOW)
        admin_event = await quota.reserve(users[2], "ask", is_admin=True, now=NOW)
        return e.value.code, admin_event

    code, admin_event = run(scenario)
    assert code == "global_ask_quota" and isinstance(admin_event, int)


def test_yesterday_does_not_count():
    async def scenario():
        u = await _user()
        yesterday = NOW - timedelta(days=1)
        for _ in range(3):
            await quota.finish(await quota.reserve(u, "ask", is_admin=False, now=yesterday), ok=True)
        return await quota.reserve(u, "ask", is_admin=False, now=NOW)

    assert isinstance(run(scenario), int)


def test_stale_running_is_not_counted():
    async def scenario():
        u = await _user()
        old = NOW - timedelta(minutes=11)
        for _ in range(3):
            await quota.reserve(u, "ask", is_admin=False, now=old)  # khong bao gio finish
        return await quota.reserve(u, "ask", is_admin=False, now=NOW)

    assert isinstance(run(scenario), int)


def test_parallel_reserve_never_exceeds_limit():
    async def scenario():
        u = await _user()

        async def attempt():
            try:
                await quota.reserve(u, "ask", is_admin=False, now=NOW)
                return True
            except quota.QuotaExceeded:
                return False

        results = await asyncio.gather(*[attempt() for _ in range(8)])
        return sum(results)

    assert run(scenario) == 3


def test_status_for_counts_down_and_admin_is_unlimited():
    async def scenario():
        u = await _user()
        await quota.reserve(u, "ask", is_admin=False, now=NOW)
        return (
            await quota.status_for(u, is_admin=False, now=NOW),
            await quota.status_for(u, is_admin=True, now=NOW),
        )

    mine, admin = run(scenario)
    assert mine["asks_left"] == 2 and mine["asks_limit"] == 3 and mine["ingests_left"] == 1
    assert mine["resets_at"] == datetime(2026, 12, 5, 17, 0, tzinfo=UTC)
    assert admin["asks_left"] is None and admin["ingests_left"] is None


def test_status_for_respects_global_cap():
    async def scenario():
        users = [await _user(f"g{i}@x.com") for i in range(3)]
        for u in users[:2]:
            for _ in range(2):
                await quota.reserve(u, "ask", is_admin=False, now=NOW)
        await quota.reserve(users[2], "ask", is_admin=False, now=NOW)
        return await quota.status_for(users[2], is_admin=False, now=NOW)

    assert run(scenario)["asks_left"] == 0


def test_reserve_waits_for_the_kind_lock():
    """Giu advisory lock cua 'ask' o 1 ket noi khac: reserve('ask') phai cho, reserve('ingest') thi khong."""

    async def scenario():
        u = await _user()
        pool = await repository.get_pool()
        holder = await pool.acquire()
        tx = holder.transaction()
        await tx.start()
        await holder.execute("SELECT pg_advisory_xact_lock($1)", quota._LOCK_KEYS["ask"])
        task = asyncio.create_task(quota.reserve(u, "ask", is_admin=False, now=NOW))
        try:
            await asyncio.sleep(0.3)
            blocked = not task.done()
            ingest_id = await asyncio.wait_for(quota.reserve(u, "ingest", is_admin=False, now=NOW), 1)
        finally:
            await tx.commit()  # nha lock
            await pool.release(holder)
        ask_id = await asyncio.wait_for(task, 5)
        return blocked, ingest_id, ask_id

    blocked, ingest_id, ask_id = run(scenario)
    assert blocked, "reserve('ask') khong cho lock 'ask' -> lock khong duoc dung"
    assert isinstance(ingest_id, int), "reserve('ingest') bi chan boi lock 'ask' (khoa phai tach theo loai)"
    assert isinstance(ask_id, int)


def test_parallel_reserve_respects_global_cap():
    async def scenario():
        users = [await _user(f"p{i}@x.com") for i in range(6)]

        async def attempt(u):
            try:
                await quota.reserve(u, "ask", is_admin=False, now=NOW)
                return "ok"
            except quota.QuotaExceeded as e:
                return e.code

        return await asyncio.gather(*[attempt(u) for u in users])

    results = run(scenario)
    assert results.count("ok") == 5
    assert results.count("global_ask_quota") == 1


def test_ingest_user_limit():
    async def scenario():
        u = await _user()
        first = await quota.reserve(u, "ingest", is_admin=False, now=NOW)
        with pytest.raises(quota.QuotaExceeded) as e:
            await quota.reserve(u, "ingest", is_admin=False, now=NOW)
        return first, e.value.code

    first, code = run(scenario)
    assert isinstance(first, int)
    assert code == "ingest_quota"


def test_ingest_global_cap(monkeypatch):
    monkeypatch.setattr(settings, "global_ingests_per_day", 2)

    async def scenario():
        users = [await _user(f"i{i}@x.com") for i in range(3)]
        for u in users[:2]:
            await quota.reserve(u, "ingest", is_admin=False, now=NOW)
        with pytest.raises(quota.QuotaExceeded) as e:
            await quota.reserve(users[2], "ingest", is_admin=False, now=NOW)
        return e.value.code

    assert run(scenario) == "global_ingest_quota"


def test_deleting_user_keeps_usage_rows_anonymised_and_global_cap_holds():
    """Xoa tai khoan khong duoc reset tran toan he thong (final review #2)."""
    async def scenario():
        gone = await _user("gone@x.com")
        stay = await _user("stay@x.com")
        for _ in range(3):
            await quota.finish(await quota.reserve(gone, "ask", is_admin=False, now=NOW), ok=True)
        await quota.reserve(stay, "ask", is_admin=False, now=NOW)  # tong = 4
        await accounts.delete_user(gone)
        pool = await repository.get_pool()
        rows = await pool.fetch("SELECT user_id, status FROM usage_events ORDER BY id")
        left = (await quota.status_for(stay, is_admin=False, now=NOW))["asks_left"]
        # Con 1 luot toan he thong (5 - 4 = 1), user moi dung xong thi dung tran toan he thong
        newcomer = await _user("new@x.com")
        await quota.reserve(newcomer, "ask", is_admin=False, now=NOW)
        with pytest.raises(quota.QuotaExceeded) as e:
            await quota.reserve(newcomer, "ask", is_admin=False, now=NOW)
        return rows, e.value.code, left

    rows, code, left = run(scenario)
    assert len(rows) == 4 and [r["user_id"] for r in rows].count(None) == 3
    assert code == "global_ask_quota"
    assert left == 1  # min(3 - 1 cua rieng minh, 5 - 4 toan he thong): 3 dong NULL van tinh vao tong
