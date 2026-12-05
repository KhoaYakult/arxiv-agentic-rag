"""Integration test Phase 2.6: schema tai khoan + accounts storage tren Postgres that (pgtest)."""

import uuid

from app.storage import accounts, repository
from tests.integration.conftest import run

PUBLIC_TABLES = ["papers", "sections", "chunks", "paper_cards", "users", "threads", "chat_messages", "usage_events"]

U1 = str(uuid.uuid4())
U2 = str(uuid.uuid4())


def test_new_tables_exist_and_rls_enabled():
    async def scenario():
        pool = await repository.get_pool()
        rows = await pool.fetch(
            "SELECT relname, relrowsecurity FROM pg_class WHERE relname = ANY($1::text[]) AND relkind = 'r'",
            PUBLIC_TABLES,
        )
        return {r["relname"]: r["relrowsecurity"] for r in rows}

    got = run(scenario)
    assert set(got) == set(PUBLIC_TABLES)
    assert all(got.values()), f"bang chua bat RLS: {[t for t, on in got.items() if not on]}"


def test_papers_has_uploaded_by_column():
    async def scenario():
        pool = await repository.get_pool()
        return await pool.fetchval(
            "SELECT data_type FROM information_schema.columns WHERE table_name='papers' AND column_name='uploaded_by'"
        )

    assert run(scenario) == "uuid"


async def _seed_paper(pid="p1", uploaded_by=None):
    await repository.upsert_paper(pid, "Title", f"{pid}.pdf", uploaded_by=uploaded_by)
    await repository.set_paper_status(pid, "ready", num_chunks=0)


def test_touch_user_creates_then_updates():
    async def scenario():
        a = await accounts.touch_user(U1, "a@x.com", "A", None, allow_create=True)
        b = await accounts.touch_user(U1, "a2@x.com", "A2", "http://img", allow_create=True)
        return a, b

    a, b = run(scenario)
    assert a.id == U1 and a.email == "a@x.com" and a.blocked is False
    assert b.email == "a2@x.com" and b.avatar_url == "http://img"


def test_touch_user_without_create_returns_none_for_new_user():
    assert run(lambda: accounts.touch_user(U1, "a@x.com", None, None, allow_create=False)) is None


def test_touch_user_without_create_still_updates_existing():
    async def scenario():
        await accounts.touch_user(U1, "a@x.com", None, None, allow_create=True)
        return await accounts.touch_user(U1, "new@x.com", None, None, allow_create=False)

    assert run(scenario).email == "new@x.com"


def test_blocked_flag_is_returned():
    async def scenario():
        await accounts.touch_user(U1, "a@x.com", None, None, allow_create=True)
        pool = await repository.get_pool()
        await pool.execute("UPDATE users SET blocked = true WHERE id = $1", U1)
        return await accounts.touch_user(U1, "a@x.com", None, None, allow_create=True)

    assert run(scenario).blocked is True


def test_threads_and_messages_roundtrip():
    async def scenario():
        await accounts.touch_user(U1, "a@x.com", None, None, allow_create=True)
        await _seed_paper()
        assert await accounts.current_thread(U1, "p1") is None
        t1 = await accounts.create_thread(U1, "p1")
        await accounts.add_exchange(t1, "Hoi?", "Dap [1].", [{"chunk_id": "c1", "page_num": 3}])
        t2 = await accounts.create_thread(U1, "p1")
        return t1, t2, await accounts.current_thread(U1, "p1"), await accounts.list_messages(t1), await accounts.get_thread(t1)

    t1, t2, cur, msgs, row = run(scenario)
    assert cur == t2 and t1 != t2
    assert [m["role"] for m in msgs] == ["user", "assistant"]
    assert msgs[1]["content"] == "Dap [1]." and msgs[1]["sources"] == [{"chunk_id": "c1", "page_num": 3}]
    assert row == {"thread_id": t1, "user_id": U1, "paper_id": "p1"}


def test_delete_paper_cascades_threads_and_messages():
    async def scenario():
        await accounts.touch_user(U2, "b@x.com", None, None, allow_create=True)
        await _seed_paper()
        t = await accounts.create_thread(U2, "p1")
        await accounts.add_exchange(t, "q", "a", [])
        await repository.delete_paper("p1")
        pool = await repository.get_pool()
        return await accounts.get_thread(t), await pool.fetchval("SELECT count(*) FROM chat_messages")

    thread, n = run(scenario)
    assert thread is None and n == 0


def test_delete_user_keeps_their_paper_and_clears_uploader():
    async def scenario():
        await accounts.touch_user(U1, "a@x.com", None, None, allow_create=True)
        await _seed_paper(uploaded_by=U1)
        await accounts.create_thread(U1, "p1")
        await accounts.delete_user(U1)
        return await repository.get_paper("p1"), await accounts.thread_ids_for_user(U1)

    paper, threads = run(scenario)
    assert paper is not None and paper["uploaded_by"] is None and threads == []


def test_delete_checkpoints_is_noop_without_tables_and_removes_rows_with_tables(monkeypatch):
    # Khong dung ten bang `checkpoints` that: test_checkpointer_pg.py tao bang do trong cung DB test.
    monkeypatch.setattr(accounts, "CHECKPOINT_TABLES", ("ckpt_test_tbl",))

    async def scenario():
        await accounts.delete_checkpoints(["t-x"])  # bang chua ton tai -> khong loi
        pool = await repository.get_pool()
        await pool.execute("CREATE TABLE ckpt_test_tbl (thread_id TEXT, checkpoint_ns TEXT, checkpoint_id TEXT)")
        await pool.execute("INSERT INTO ckpt_test_tbl VALUES ('t-x', '', '1'), ('t-y', '', '1')")
        await accounts.delete_checkpoints(["t-x"])
        left = await pool.fetch("SELECT thread_id FROM ckpt_test_tbl")
        await pool.execute("DROP TABLE ckpt_test_tbl")
        return [r["thread_id"] for r in left]

    assert run(scenario) == ["t-y"]


def test_upsert_never_changes_existing_owner():
    """Ghi de row da co chu khong doi uploaded_by (final review #1); row cu (NULL) thi nhan chu moi."""
    async def scenario():
        await accounts.touch_user(U1, "a@x.com", None, None, allow_create=True)
        await accounts.touch_user(U2, "b@x.com", None, None, allow_create=True)
        await repository.upsert_paper("p1", "T", "p1.pdf", uploaded_by=U1)
        await repository.upsert_paper("p1", "T2", "p1.pdf", uploaded_by=U2)  # nguoi khac ghi de
        owned = (await repository.get_paper("p1"))["uploaded_by"]
        await repository.upsert_paper("p1", "T3", "p1.pdf", uploaded_by=None)  # admin giu chu cu
        kept = (await repository.get_paper("p1"))["uploaded_by"]
        await repository.upsert_paper("old", "T", "old.pdf", uploaded_by=None)
        await repository.upsert_paper("old", "T", "old.pdf", uploaded_by=U2)  # row cu NULL -> nhan chu
        claimed = (await repository.get_paper("old"))["uploaded_by"]
        return owned, kept, claimed

    owned, kept, claimed = run(scenario)
    assert str(owned) == U1 and str(kept) == U1 and str(claimed) == U2
