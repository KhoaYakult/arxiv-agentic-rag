"""Integration test Phase 2.6: schema tai khoan + accounts storage tren Postgres that (pgtest)."""

from app.storage import repository
from tests.integration.conftest import run

PUBLIC_TABLES = ["papers", "sections", "chunks", "paper_cards", "users", "threads", "chat_messages", "usage_events"]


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
