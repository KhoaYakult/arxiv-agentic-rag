"""Test route Phase 2.6 voi user gia (dependency_overrides) va storage gia - khong DB, khong mang."""

from types import SimpleNamespace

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
    def test_list_has_category_created_and_preview(self, monkeypatch):
        import datetime as dt

        async def list_papers():
            return [{"paper_id": "arxiv-1706.03762", "title": "A", "num_chunks": 1, "status": "ready", "has_pdf": True,
                     "uploaded_by": None, "arxiv_category": "cs.CL",
                     "created_at": dt.datetime(2026, 12, 4, 3, 0, tzinfo=dt.UTC),
                     "abstract_text": "Abstract. The dominant models <!-- page:1 --> are RNNs."}]

        monkeypatch.setattr(repository, "list_papers", list_papers)
        p = make_app(ALICE, monkeypatch).get("/api/v1/papers").json()["papers"][0]
        assert p["arxiv_category"] == "cs.CL"
        assert p["created_at"].startswith("2026-12-04T03:00:00")
        assert p["abstract_preview"] == "The dominant models are RNNs."

    def test_uploader_can_delete_own_only(self, monkeypatch, papers):
        got = {p["paper_id"]: p["can_delete"] for p in make_app(ALICE, monkeypatch).get("/api/v1/papers").json()["papers"]}
        assert got == {"p1": True, "old": False}

    def test_admin_can_delete_all(self, monkeypatch, papers):
        got = {p["paper_id"]: p["can_delete"] for p in make_app(ADMIN, monkeypatch).get("/api/v1/papers").json()["papers"]}
        assert got == {"p1": True, "old": True}

    def test_list_arxiv_id_none_for_uploads(self, monkeypatch, papers):
        got = {p["paper_id"]: p["arxiv_id"] for p in make_app(ALICE, monkeypatch).get("/api/v1/papers").json()["papers"]}
        assert got == {"p1": None, "old": None}

    def test_list_arxiv_id_from_paper_id(self, monkeypatch):
        async def list_papers():
            return [{"paper_id": "arxiv-1706.03762", "title": "A", "num_chunks": 1, "status": "ready",
                     "has_pdf": True, "uploaded_by": None}]

        monkeypatch.setattr(repository, "list_papers", list_papers)
        got = make_app(ALICE, monkeypatch).get("/api/v1/papers").json()["papers"]
        assert got[0]["arxiv_id"] == "1706.03762"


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

        async def get_paper(pid):
            return state.get("by_id", {}).get(pid)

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
        monkeypatch.setattr(repository, "get_paper", get_paper)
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


class TestPaperIdTakeover:
    """Client chon paper_id khong duoc chiem/ghi de paper cua nguoi khac (final review #1)."""

    @pytest.fixture
    def ingest(self, monkeypatch, tmp_path):
        state = {"reserved": [], "finished": [], "upserts": [], "by_id": {"p1": dict(PAPER, status="ready")}}

        async def get_paper_by_hash(h):
            return None

        async def get_paper(pid):
            return state["by_id"].get(pid)

        async def upsert_paper(**kw):
            state["upserts"].append(kw)

        async def reserve(uid, kind, *, is_admin, now=None):
            state["reserved"].append((uid, kind))
            return 7

        async def finish(eid, ok):
            state["finished"].append((eid, ok))

        monkeypatch.setattr(repository, "get_paper_by_hash", get_paper_by_hash)
        monkeypatch.setattr(repository, "get_paper", get_paper)
        monkeypatch.setattr(repository, "upsert_paper", upsert_paper)
        monkeypatch.setattr(quota, "reserve", reserve)
        monkeypatch.setattr(quota, "finish", finish)
        monkeypatch.setattr(settings, "data_dir", tmp_path)
        monkeypatch.setattr(routes, "_process_and_index_paper", lambda *a, **k: None)
        return state

    def _upload(self, client, paper_id="p1"):
        return client.post(
            "/api/v1/upload",
            files={"file": ("x.pdf", b"%PDF-1.4 hello", "application/pdf")},
            data={"paper_id": paper_id},
        )

    def test_non_admin_cannot_choose_paper_id(self, monkeypatch, ingest):
        r = self._upload(make_app(BOB, monkeypatch))
        assert r.status_code == 202
        new_id = r.json()["paper_id"]
        assert new_id != "p1" and new_id.startswith("x-")
        assert ingest["upserts"][0]["paper_id"] == new_id
        assert ingest["upserts"][0]["uploaded_by"] == BOB.id
        assert ingest["by_id"]["p1"]["uploaded_by"] == ALICE.id  # hang cua Alice khong bi dung toi

    def test_non_admin_invalid_paper_id_field_is_ignored_not_400(self, monkeypatch, ingest):
        assert self._upload(make_app(BOB, monkeypatch), paper_id="../evil").status_code == 202

    def test_admin_may_choose_paper_id(self, monkeypatch, ingest):
        r = self._upload(make_app(ADMIN, monkeypatch), paper_id="my-id")
        assert r.status_code == 202 and r.json()["paper_id"] == "my-id"

    def test_admin_still_gets_paper_id_validated(self, monkeypatch, ingest):
        assert self._upload(make_app(ADMIN, monkeypatch), paper_id="../evil").status_code == 400

    def test_admin_overwriting_foreign_row_keeps_owner(self, monkeypatch, ingest):
        r = self._upload(make_app(ADMIN, monkeypatch), paper_id="p1")
        assert r.status_code == 202
        assert ingest["upserts"][0]["uploaded_by"] is None  # SQL COALESCE giu ALICE

    def test_direct_call_with_foreign_paper_id_is_409_and_costs_nothing(self, monkeypatch, ingest):
        import asyncio

        from fastapi import BackgroundTasks, HTTPException, Response

        with pytest.raises(HTTPException) as ei:
            asyncio.run(routes._register_and_queue(
                BackgroundTasks(), Response(), content=b"%PDF-1.4 hello", paper_id="p1",
                title="T", filename="x.pdf", user=BOB,
            ))
        assert ei.value.status_code == 409 and ei.value.detail["code"] == "conflict"
        assert ingest["reserved"] == [] and ingest["upserts"] == []

    def test_direct_call_legacy_null_owner_is_409_for_non_admin(self, monkeypatch, ingest):
        import asyncio

        from fastapi import BackgroundTasks, HTTPException, Response

        ingest["by_id"]["old"] = dict(OLD)
        with pytest.raises(HTTPException) as ei:
            asyncio.run(routes._register_and_queue(
                BackgroundTasks(), Response(), content=b"%PDF-1.4 hello", paper_id="old",
                title="T", filename="x.pdf", user=ALICE,
            ))
        assert ei.value.status_code == 409 and ingest["reserved"] == []

    def test_owner_may_overwrite_own_row(self, monkeypatch, ingest):
        import asyncio

        from fastapi import BackgroundTasks, Response

        asyncio.run(routes._register_and_queue(
            BackgroundTasks(), Response(), content=b"%PDF-1.4 hello", paper_id="p1",
            title="T", filename="x.pdf", user=ALICE,
        ))
        assert ingest["upserts"][0]["uploaded_by"] == ALICE.id

    def test_arxiv_reimport_of_failed_foreign_paper_keeps_original_owner(self, monkeypatch, ingest):
        ingest["by_id"]["arxiv-2401.15884"] = {
            "paper_id": "arxiv-2401.15884", "title": "T", "num_chunks": 0, "status": "failed",
            "uploaded_by": ALICE.id,
        }

        async def download(arxiv_id):
            return b"%PDF-1.4 hello"

        async def meta(arxiv_id):
            return "Real title", "Ada Lovelace, Alan Turing", "cs.CL"

        monkeypatch.setattr(routes, "_download_arxiv_pdf", download)
        monkeypatch.setattr(routes, "_fetch_arxiv_meta", meta)
        r = make_app(BOB, monkeypatch).post("/api/v1/papers/arxiv", json={"arxiv_id": "2401.15884"})
        assert r.status_code == 202
        assert ingest["reserved"] == [(BOB.id, "ingest")]  # Bob van ton luot cua minh
        assert ingest["upserts"][0]["uploaded_by"] is None  # None + COALESCE = giu ALICE
        assert ingest["upserts"][0]["authors"] == "Ada Lovelace, Alan Turing"
        assert ingest["upserts"][0]["arxiv_id"] == "2401.15884"
        assert ingest["upserts"][0]["arxiv_category"] == "cs.CL"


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


T_ALICE = "11111111-1111-1111-1111-111111111111"


class TestAsk:
    @pytest.fixture
    def env(self, monkeypatch, papers):
        st = {"threads": {T_ALICE: {"thread_id": T_ALICE, "user_id": ALICE.id, "paper_id": "p1"}},
              "finished": [], "exchanges": [], "created": []}

        async def get_thread(tid):
            return st["threads"].get(tid)

        async def create_thread(uid, pid):
            st["created"].append((uid, pid))
            return "22222222-2222-2222-2222-222222222222"

        async def add_exchange(tid, q, a, sources):
            st["exchanges"].append((tid, q, a, len(sources)))

        async def reserve(uid, kind, *, is_admin, now=None):
            if st.get("exceed"):
                raise quota.QuotaExceeded(st["exceed"])
            return 5

        async def finish(eid, ok):
            st["finished"].append((eid, ok))

        async def fake_ask(question, paper_id, thread_id):
            if st.get("raise"):
                raise st["raise"]
            return {"messages": [SimpleNamespace(content="Dap [1].")], "grade": "yes", "rewrite_count": 0,
                    "retrieved_chunks": [{"chunk_id": "c1", "text": "t", "page_num": 2, "parent_section_name": "S"}]}

        monkeypatch.setattr(accounts, "get_thread", get_thread)
        monkeypatch.setattr(accounts, "create_thread", create_thread)
        monkeypatch.setattr(accounts, "add_exchange", add_exchange)
        monkeypatch.setattr(quota, "reserve", reserve)
        monkeypatch.setattr(quota, "finish", finish)
        monkeypatch.setattr("app.agent.rag_graph.ask", fake_ask)
        return st

    def ask(self, user, monkeypatch, **body):
        return make_app(user, monkeypatch).post("/api/v1/ask", json={"question": "Hoi gi do?", "paper_id": "p1", **body})

    def test_own_thread_ok_and_saved(self, monkeypatch, env):
        r = self.ask(ALICE, monkeypatch, thread_id=T_ALICE)
        assert r.status_code == 200 and r.json()["thread_id"] == T_ALICE
        assert env["exchanges"] == [(T_ALICE, "Hoi gi do?", "Dap [1].", 1)] and env["finished"] == [(5, True)]

    def test_other_users_thread_is_404(self, monkeypatch, env):
        r = self.ask(BOB, monkeypatch, thread_id=T_ALICE)
        assert r.status_code == 404 and env["exchanges"] == []

    def test_thread_of_other_paper_is_404(self, monkeypatch, env):
        env["threads"][T_ALICE]["paper_id"] = "old"
        assert self.ask(ALICE, monkeypatch, thread_id=T_ALICE).status_code == 404

    def test_no_thread_creates_one(self, monkeypatch, env):
        r = self.ask(ALICE, monkeypatch)
        assert r.json()["thread_id"] == "22222222-2222-2222-2222-222222222222"
        assert env["created"] == [(ALICE.id, "p1")]

    def test_client_chosen_thread_id_rejected(self, monkeypatch, env):
        assert self.ask(ALICE, monkeypatch, thread_id="web_abc").status_code == 422

    def test_quota_exceeded_429_and_no_thread_created(self, monkeypatch, env):
        env["exceed"] = "ask_quota"
        r = self.ask(ALICE, monkeypatch)
        assert r.status_code == 429 and r.json()["detail"]["code"] == "ask_quota" and env["created"] == []

    def test_agent_error_refunds_and_hides_details(self, monkeypatch, env):
        env["raise"] = RuntimeError("secret internals")
        r = self.ask(ALICE, monkeypatch, thread_id=T_ALICE)
        assert r.status_code == 500 and "secret" not in r.text and env["finished"] == [(5, False)]

    def test_per_minute_rate_limit_is_provider_busy(self, monkeypatch, env):
        env["raise"] = RuntimeError("Error code: 429 - Rate limit reached on tokens per minute (TPM): Limit 8000")
        r = self.ask(ALICE, monkeypatch, thread_id=T_ALICE)
        assert r.status_code == 429 and r.json()["detail"]["code"] == "provider_busy" and env["finished"] == [(5, False)]

    def test_bookkeeping_failure_after_answer_still_returns_answer(self, monkeypatch, env):
        async def boom_exchange(tid, q, a, sources):
            raise RuntimeError("db down")

        async def boom_finish(eid, ok):
            raise RuntimeError("db down")

        monkeypatch.setattr(accounts, "add_exchange", boom_exchange)
        monkeypatch.setattr(quota, "finish", boom_finish)
        r = self.ask(ALICE, monkeypatch, thread_id=T_ALICE)
        assert r.status_code == 200 and r.json()["answer"] == "Dap [1]."

    def test_refund_failure_does_not_mask_original_error(self, monkeypatch, env):
        async def boom_finish(eid, ok):
            raise RuntimeError("db down")

        env["raise"] = RuntimeError("Error code: 429 - tokens per minute (TPM)")
        monkeypatch.setattr(quota, "finish", boom_finish)
        r = self.ask(ALICE, monkeypatch, thread_id=T_ALICE)
        assert r.status_code == 429 and r.json()["detail"]["code"] == "provider_busy"


class TestConversation:
    def test_get_returns_own_messages(self, monkeypatch, papers):
        async def current_thread(uid, pid):
            return T_ALICE if uid == ALICE.id else None

        async def list_messages(tid):
            return [{"id": 1, "role": "user", "content": "q", "sources": [], "created_at": "2026-12-05T03:00:00Z"},
                    {"id": 2, "role": "assistant", "content": "a [1]", "created_at": "2026-12-05T03:00:01Z",
                     "sources": [{"chunk_id": "c1", "section": "S", "content_preview": "t", "page_num": 2, "text": "t"}]}]

        monkeypatch.setattr(accounts, "current_thread", current_thread)
        monkeypatch.setattr(accounts, "list_messages", list_messages)
        mine = make_app(ALICE, monkeypatch).get("/api/v1/papers/p1/conversation").json()
        other = make_app(BOB, monkeypatch).get("/api/v1/papers/p1/conversation").json()
        assert mine["thread_id"] == T_ALICE and [m["role"] for m in mine["messages"]] == ["user", "assistant"]
        assert mine["messages"][1]["sources"][0]["page_num"] == 2
        assert other == {"thread_id": None, "messages": []}

    def test_post_creates_new_thread_404_for_missing_paper(self, monkeypatch, papers):
        async def create_thread(uid, pid):
            return "33333333-3333-3333-3333-333333333333"

        monkeypatch.setattr(accounts, "create_thread", create_thread)
        c = make_app(ALICE, monkeypatch)
        assert c.post("/api/v1/papers/p1/conversation").json() == {"thread_id": "33333333-3333-3333-3333-333333333333"}
        assert c.post("/api/v1/papers/nope/conversation").status_code == 404


class TestMe:
    def test_me_returns_quota(self, monkeypatch):
        async def status_for(uid, *, is_admin, now=None):
            return {"asks_left": 7, "asks_limit": 10, "ingests_left": 1, "ingests_limit": 1, "resets_at": "2026-12-05T17:00:00Z"}

        monkeypatch.setattr(quota, "status_for", status_for)
        body = make_app(ALICE, monkeypatch).get("/api/v1/me").json()
        assert body["email"] == "a@x.com" and body["quota"]["asks_left"] == 7 and body["is_admin"] is False

    def test_delete_me_removes_auth_user_then_data(self, monkeypatch):
        log = []

        async def auth_delete(uid):
            log.append(("auth", uid))

        async def thread_ids_for_user(uid):
            return ["t1"]

        async def delete_checkpoints(ids):
            log.append(("ckpt", ids))

        async def delete_user(uid):
            log.append(("user", uid))

        monkeypatch.setattr(routes, "_delete_auth_user", auth_delete)
        monkeypatch.setattr(accounts, "thread_ids_for_user", thread_ids_for_user)
        monkeypatch.setattr(accounts, "delete_checkpoints", delete_checkpoints)
        monkeypatch.setattr(accounts, "delete_user", delete_user)
        assert make_app(ALICE, monkeypatch).delete("/api/v1/me").status_code == 204
        assert log == [("auth", ALICE.id), ("ckpt", ["t1"]), ("user", ALICE.id)]

    def test_delete_me_keeps_data_when_auth_delete_fails(self, monkeypatch):
        from fastapi import HTTPException

        async def auth_delete(uid):
            raise HTTPException(status_code=502, detail={"code": "server_error", "message": "x"})

        called = []

        async def delete_user(uid):
            called.append(uid)

        monkeypatch.setattr(routes, "_delete_auth_user", auth_delete)
        monkeypatch.setattr(accounts, "delete_user", delete_user)
        assert make_app(ALICE, monkeypatch).delete("/api/v1/me").status_code == 502 and called == []
