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
