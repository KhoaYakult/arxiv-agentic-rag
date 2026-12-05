"""Test route Phase 2.6 voi user gia (dependency_overrides) va storage gia - khong DB, khong mang."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import routes
from app.api.auth import CurrentUser, current_user
from app.config import settings
from app.storage import accounts, quota, repository

ALICE = CurrentUser(id="aaaaaaaa-0000-0000-0000-000000000001", email="a@x.com", name="A", avatar_url=None, is_admin=False)
BOB = CurrentUser(id="bbbbbbbb-0000-0000-0000-000000000002", email="b@x.com", name="B", avatar_url=None, is_admin=False)
ADMIN = CurrentUser(id="cccccccc-0000-0000-0000-000000000003", email="boss@x.com", name=None, avatar_url=None, is_admin=True)


def make_app(user: CurrentUser, monkeypatch) -> TestClient:
    monkeypatch.setattr(settings, "app_api_key", "")
    app = FastAPI()
    app.include_router(routes.router, prefix="/api/v1")
    app.dependency_overrides[current_user] = lambda: user
    return TestClient(app)


PAPER = {"paper_id": "p1", "title": "T", "num_chunks": 3, "status": "ready", "has_pdf": False, "uploaded_by": ALICE.id}
OLD = {"paper_id": "old", "title": "Old", "num_chunks": 1, "status": "ready", "has_pdf": False, "uploaded_by": None}


@pytest.fixture
def papers(monkeypatch):
    async def list_papers():
        return [PAPER, OLD]

    async def get_paper(pid):
        return {"p1": PAPER, "old": OLD}.get(pid)

    monkeypatch.setattr(repository, "list_papers", list_papers)
    monkeypatch.setattr(repository, "get_paper", get_paper)


class TestCanDelete:
    def test_uploader_can_delete_own_only(self, monkeypatch, papers):
        got = {p["paper_id"]: p["can_delete"] for p in make_app(ALICE, monkeypatch).get("/api/v1/papers").json()["papers"]}
        assert got == {"p1": True, "old": False}

    def test_admin_can_delete_all(self, monkeypatch, papers):
        got = {p["paper_id"]: p["can_delete"] for p in make_app(ADMIN, monkeypatch).get("/api/v1/papers").json()["papers"]}
        assert got == {"p1": True, "old": True}


class TestDelete:
    @pytest.fixture
    def deleted(self, monkeypatch, papers):
        log = []

        async def thread_ids_for_paper(pid):
            return ["t1", "t2"]

        async def delete_checkpoints(ids):
            log.append(("ckpt", ids))

        async def delete_paper(pid):
            log.append(("paper", pid))

        monkeypatch.setattr(accounts, "thread_ids_for_paper", thread_ids_for_paper)
        monkeypatch.setattr(accounts, "delete_checkpoints", delete_checkpoints)
        monkeypatch.setattr(repository, "delete_paper", delete_paper)
        monkeypatch.setattr("app.storage.pdf_store.is_enabled", lambda: False)
        return log

    def test_other_user_gets_403_forbidden(self, monkeypatch, deleted):
        r = make_app(BOB, monkeypatch).delete("/api/v1/papers/p1")
        assert r.status_code == 403 and r.json()["detail"]["code"] == "forbidden"
        assert deleted == []

    def test_old_paper_only_admin(self, monkeypatch, deleted):
        assert make_app(ALICE, monkeypatch).delete("/api/v1/papers/old").status_code == 403
        assert make_app(ADMIN, monkeypatch).delete("/api/v1/papers/old").status_code == 204

    def test_delete_cleans_checkpoints(self, monkeypatch, deleted):
        assert make_app(ALICE, monkeypatch).delete("/api/v1/papers/p1").status_code == 204
        assert deleted == [("ckpt", ["t1", "t2"]), ("paper", "p1")]


class TestIngestQuota:
    @pytest.fixture
    def ingest(self, monkeypatch, tmp_path):
        state = {"reserved": [], "finished": [], "upserts": []}

        async def get_paper_by_hash(h):
            return state.get("existing")

        async def upsert_paper(**kw):
            state["upserts"].append(kw)

        async def reserve(uid, kind, *, is_admin, now=None):
            if state.get("exceed"):
                raise quota.QuotaExceeded(state["exceed"])
            state["reserved"].append((uid, kind))
            return 42

        async def finish(eid, ok):
            state["finished"].append((eid, ok))

        monkeypatch.setattr(repository, "get_paper_by_hash", get_paper_by_hash)
        monkeypatch.setattr(repository, "upsert_paper", upsert_paper)
        monkeypatch.setattr(quota, "reserve", reserve)
        monkeypatch.setattr(quota, "finish", finish)
        monkeypatch.setattr(settings, "data_dir", tmp_path)
        monkeypatch.setattr(routes, "_process_and_index_paper", lambda *a, **k: state.setdefault("jobs", []).append(a))
        return state

    def _upload(self, client):
        return client.post("/api/v1/upload", files={"file": ("x.pdf", b"%PDF-1.4 hello", "application/pdf")})

    def test_new_paper_reserves_and_records_uploader(self, monkeypatch, ingest):
        r = self._upload(make_app(ALICE, monkeypatch))
        assert r.status_code == 202
        assert ingest["reserved"] == [(ALICE.id, "ingest")]
        assert ingest["upserts"][0]["uploaded_by"] == ALICE.id
        assert ingest["jobs"][0][2] == 42  # usage_event_id truyen cho job nen

    def test_existing_ready_paper_costs_nothing(self, monkeypatch, ingest):
        ingest["existing"] = {"paper_id": "p9", "title": "T", "num_chunks": 5, "status": "ready"}
        r = self._upload(make_app(ALICE, monkeypatch))
        assert r.status_code == 200 and ingest["reserved"] == []

    def test_quota_exceeded_is_429_with_code(self, monkeypatch, ingest):
        ingest["exceed"] = "ingest_quota"
        r = self._upload(make_app(ALICE, monkeypatch))
        assert r.status_code == 429 and r.json()["detail"]["code"] == "ingest_quota"
        assert ingest["upserts"] == []


    def test_global_ingest_quota_code_passes_through(self, monkeypatch, ingest):
        ingest["exceed"] = "global_ingest_quota"
        r = self._upload(make_app(ALICE, monkeypatch))
        assert r.status_code == 429 and r.json()["detail"]["code"] == "global_ingest_quota"
        assert ingest["upserts"] == []

    def test_upsert_generic_error_refunds(self, monkeypatch, ingest):
        async def boom(**kw):
            raise ConnectionError("db down")

        monkeypatch.setattr(repository, "upsert_paper", boom)
        with pytest.raises(ConnectionError):  # loi goc duoc raise lai nguyen ven
            self._upload(make_app(ALICE, monkeypatch))
        assert ingest["finished"] == [(42, False)]
        assert "jobs" not in ingest

    def test_upsert_unique_violation_refunds(self, monkeypatch, ingest):
        import asyncpg

        async def boom(**kw):
            raise asyncpg.exceptions.UniqueViolationError("dup")

        monkeypatch.setattr(repository, "upsert_paper", boom)
        r = self._upload(make_app(ALICE, monkeypatch))
        assert r.status_code == 500
        assert ingest["finished"] == [(42, False)]

    def test_refund_failure_does_not_mask_original_error(self, monkeypatch, ingest):
        async def boom(**kw):
            raise asyncpg_unique()

        async def bad_finish(eid, ok):
            raise RuntimeError("finish down")

        monkeypatch.setattr(repository, "upsert_paper", boom)
        monkeypatch.setattr(quota, "finish", bad_finish)
        r = self._upload(make_app(ALICE, monkeypatch))
        assert r.status_code == 500 and "file_hash" in r.json()["detail"]

    def test_over_quota_does_not_clear_other_rows_hash(self, monkeypatch, ingest):
        cleared = []

        async def clear(pid):
            cleared.append(pid)

        ingest["existing"] = {"paper_id": "p9", "title": "T", "num_chunks": 0, "status": "failed"}
        ingest["exceed"] = "ingest_quota"
        monkeypatch.setattr(repository, "clear_stale_file_hash", clear)
        r = self._upload(make_app(ALICE, monkeypatch))
        assert r.status_code == 429 and cleared == []

    def test_clear_stale_failure_refunds(self, monkeypatch, ingest):
        async def clear(pid):
            raise ConnectionError("db down")

        ingest["existing"] = {"paper_id": "p9", "title": "T", "num_chunks": 0, "status": "failed"}
        monkeypatch.setattr(repository, "clear_stale_file_hash", clear)
        with pytest.raises(ConnectionError):
            self._upload(make_app(ALICE, monkeypatch))
        assert ingest["finished"] == [(42, False)]


def asyncpg_unique():
    import asyncpg

    return asyncpg.exceptions.UniqueViolationError("dup")


class TestArxivImportCostsNothingWhenKnown:
    @pytest.fixture
    def arxiv(self, monkeypatch):
        state = {"reserved": []}

        async def reserve(uid, kind, *, is_admin, now=None):
            state["reserved"].append(uid)
            return 1

        async def no_network(arxiv_id):
            raise AssertionError("khong duoc tai arxiv")

        monkeypatch.setattr(quota, "reserve", reserve)
        monkeypatch.setattr(routes, "_download_arxiv_pdf", no_network)
        return state

    @pytest.mark.parametrize("status_", ["ready", "processing"])
    def test_known_paper_returns_without_quota(self, monkeypatch, arxiv, status_):
        async def get_paper(pid):
            return {"paper_id": pid, "title": "T", "num_chunks": 4, "status": status_}

        monkeypatch.setattr(repository, "get_paper", get_paper)
        r = make_app(ALICE, monkeypatch).post("/api/v1/papers/arxiv", json={"arxiv_id": "2401.15884"})
        assert r.status_code == (200 if status_ == "ready" else 202)
        assert arxiv["reserved"] == []


def test_real_router_without_user_override_is_401(monkeypatch):
    async def no_db(*a, **k):
        raise AssertionError("khong duoc cham DB")

    monkeypatch.setattr(settings, "app_api_key", "")
    monkeypatch.setattr(accounts, "touch_user", no_db)
    app = FastAPI()
    app.include_router(routes.router, prefix="/api/v1")
    assert TestClient(app).get("/api/v1/papers").status_code == 401


class TestBackgroundJobUsage:
    @pytest.fixture
    def job(self, monkeypatch, tmp_path):
        state = {"finished": [], "statuses": []}

        async def finish(eid, ok):
            state["finished"].append((eid, ok))
            if state.get("finish_raises"):
                raise RuntimeError("usage update failed")

        async def noop(*a, **k):
            return {}

        async def set_status(pid, **kw):
            state["statuses"].append(kw["status"])

        class FakeProvider:
            def embed_documents(self, texts):
                return []

        monkeypatch.setattr(quota, "finish", finish)
        monkeypatch.setattr("app.ingestion.chunker.process_paper_ingestion", lambda *a, **k: ([], []))
        monkeypatch.setattr("app.indexing.embeddings.get_embedding_provider", lambda: FakeProvider())
        monkeypatch.setattr(repository, "insert_sections", noop)
        monkeypatch.setattr(repository, "insert_chunks", noop)
        monkeypatch.setattr(repository, "set_paper_status", set_status)
        monkeypatch.setattr(routes, "_store_pdf", noop)
        return state

    def test_success_finishes_ok(self, job):
        import asyncio
        from pathlib import Path

        asyncio.run(routes._process_and_index_paper(Path("x.pdf"), "p1", 7))
        assert job["finished"] == [(7, True)]
        assert job["statuses"] == ["ready"]

    def test_failing_finish_on_success_never_fails_ready_paper(self, job):
        import asyncio
        from pathlib import Path

        job["finish_raises"] = True
        asyncio.run(routes._process_and_index_paper(Path("x.pdf"), "p1", 7))
        assert job["statuses"] == ["ready"]
        assert job["finished"] == [(7, True)]


def test_background_job_finishes_usage_event(monkeypatch, tmp_path):
    import asyncio

    finished = []

    async def finish(eid, ok):
        finished.append((eid, ok))

    def boom(*a, **k):
        raise RuntimeError("parse failed")

    async def set_status(*a, **k):
        return None

    monkeypatch.setattr(quota, "finish", finish)
    monkeypatch.setattr("app.ingestion.chunker.process_paper_ingestion", boom)
    monkeypatch.setattr(repository, "set_paper_status", set_status)
    asyncio.run(routes._process_and_index_paper(tmp_path / "x.pdf", "p1", 7))
    assert finished == [(7, False)]
