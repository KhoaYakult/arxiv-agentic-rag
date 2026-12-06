"""/library/showcase va /papers/{id}/summary voi storage gia (khong DB, khong mang)."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import routes
from app.api.auth import CurrentUser, current_user
from app.config import settings
from app.storage import repository

ALICE = CurrentUser(id="aaaaaaaa-0000-0000-0000-000000000001", email="a@x.com", name="A", avatar_url=None, is_admin=False)


def client(monkeypatch, *, key="", user=ALICE) -> TestClient:
    monkeypatch.setattr(settings, "app_api_key", key)
    app = FastAPI()
    app.include_router(routes.router, prefix="/api/v1")
    if user is not None:
        app.dependency_overrides[current_user] = lambda: user
    return TestClient(app)


ROWS = [
    {"paper_id": "arxiv-1706.03762", "arxiv_id": None, "title": "Attention"},
    {"paper_id": "arxiv-foo", "arxiv_id": None, "title": "Fake"},
    {"paper_id": "legacy", "arxiv_id": "2004.04906", "title": "DPR"},
] + [{"paper_id": f"arxiv-2401.{10000 + i}", "arxiv_id": None, "title": f"P{i}"} for i in range(10)]


class TestShowcase:
    @pytest.fixture(autouse=True)
    def rows(self, monkeypatch):
        async def candidates(limit=24):
            return ROWS

        monkeypatch.setattr(repository, "list_showcase_candidates", candidates)

    def test_needs_api_key_but_no_user(self, monkeypatch):
        c = client(monkeypatch, key="k", user=None)
        assert c.get("/api/v1/library/showcase").status_code == 401
        r = c.get("/api/v1/library/showcase", headers={"X-API-Key": "k"})
        assert r.status_code == 200

    def test_only_valid_arxiv_two_fields_max_8(self, monkeypatch):
        papers = client(monkeypatch, user=None).get("/api/v1/library/showcase").json()["papers"]
        assert papers[0] == {"arxiv_id": "1706.03762", "title": "Attention"}
        assert papers[1] == {"arxiv_id": "2004.04906", "title": "DPR"}
        assert all(set(p) == {"arxiv_id", "title"} for p in papers)
        assert "Fake" not in [p["title"] for p in papers]
        assert len(papers) == 8


class TestSummary:
    @pytest.fixture
    def store(self, monkeypatch):
        papers = {
            "arxiv-1706.03762": {"paper_id": "arxiv-1706.03762", "title": "Attention", "status": "ready",
                                 "authors": "Ashish Vaswani, Noam Shazeer", "num_pages": 15, "arxiv_id": None},
            "busy": {"paper_id": "busy", "title": "B", "status": "processing", "authors": None, "num_pages": None, "arxiv_id": None},
            "noabs": {"paper_id": "noabs", "title": "N", "status": "ready", "authors": None, "num_pages": None, "arxiv_id": None},
        }

        async def get_paper(pid):
            return papers.get(pid)

        async def get_abstract_text(pid):
            return "Abstract. The dominant models <!-- page:1 --> are RNNs." if pid == "arxiv-1706.03762" else None

        monkeypatch.setattr(repository, "get_paper", get_paper)
        monkeypatch.setattr(repository, "get_abstract_text", get_abstract_text)

    def test_ok(self, monkeypatch, store):
        r = client(monkeypatch).get("/api/v1/papers/arxiv-1706.03762/summary")
        assert r.status_code == 200
        assert r.json() == {
            "paper_id": "arxiv-1706.03762", "title": "Attention", "authors": "Ashish Vaswani, Noam Shazeer",
            "num_pages": 15, "arxiv_id": "1706.03762", "abstract": "The dominant models are RNNs.",
        }

    def test_no_abstract_is_null(self, monkeypatch, store):
        assert client(monkeypatch).get("/api/v1/papers/noabs/summary").json()["abstract"] is None

    @pytest.mark.parametrize("pid", ["missing", "busy"])
    def test_missing_or_not_ready_404(self, monkeypatch, store, pid):
        r = client(monkeypatch).get(f"/api/v1/papers/{pid}/summary")
        assert r.status_code == 404 and r.json()["detail"]["code"] == "not_found"

    def test_bad_id_400(self, monkeypatch, store):
        assert client(monkeypatch).get("/api/v1/papers/a..b/summary").status_code == 400
