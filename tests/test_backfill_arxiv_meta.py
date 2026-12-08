"""Script lap chu de + tac gia cho bai arXiv cu: chi ham thuan, khong mang, khong DB."""
import importlib.util
import pathlib

spec = importlib.util.spec_from_file_location("bf", pathlib.Path("scripts/backfill_arxiv_meta.py"))
bf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bf)

FEED = (
    '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">'
    '<entry><id>http://arxiv.org/abs/1706.03762v7</id><author><name>A V</name></author><author><name>N S</name></author>'
    '<arxiv:primary_category term="cs.CL"/></entry>'
    '<entry><id>http://arxiv.org/abs/2004.04906v3</id><author><name>V K</name></author>'
    '<arxiv:primary_category term="cs.CL"/></entry></feed>'
)


def test_parse_feed_keys_by_id_without_version():
    assert bf.parse_feed(FEED) == {"1706.03762": ("A V, N S", "cs.CL"), "2004.04906": ("V K", "cs.CL")}


def test_batches():
    assert bf.batches([str(i) for i in range(120)], 50) == [[str(i) for i in range(50)], [str(i) for i in range(50, 100)], [str(i) for i in range(100, 120)]]


def test_plan_updates_only_fills_nulls():
    rows = [
        {"paper_id": "arxiv-1706.03762", "arxiv_id": None, "authors": None, "arxiv_category": None},
        {"paper_id": "arxiv-2004.04906", "arxiv_id": None, "authors": "Kept", "arxiv_category": None},
        {"paper_id": "upload-x", "arxiv_id": None, "authors": None, "arxiv_category": None},
    ]
    meta = {"1706.03762": ("A V, N S", "cs.CL"), "2004.04906": ("V K", "cs.CL")}
    assert bf.plan_updates(rows, meta) == [("arxiv-1706.03762", "A V, N S", "cs.CL"), ("arxiv-2004.04906", None, "cs.CL")]


def test_refuses_non_postgres_url():
    import pytest
    with pytest.raises(SystemExit):
        bf.check_url("sqlite:///x.db")


def test_accepts_postgres_urls():
    bf.check_url("postgresql://u:p@h/db")
    bf.check_url("postgres://u:p@h/db")


def test_parse_feed_skips_entry_without_id_and_handles_missing_meta():
    feed = (
        '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">'
        '<entry><author><name>No Id</name></author></entry>'
        '<entry><id>http://arxiv.org/abs/2401.15884v2</id></entry></feed>'
    )
    assert bf.parse_feed(feed) == {"2401.15884": (None, None)}


def test_plan_updates_skips_rows_with_nothing_to_fill():
    rows = [{"paper_id": "arxiv-1706.03762", "arxiv_id": None, "authors": "X", "arxiv_category": "cs.LG"}]
    assert bf.plan_updates(rows, {"1706.03762": ("A V", "cs.CL")}) == []


def test_arxiv_query_url_is_https():
    assert bf.ARXIV_QUERY_URL == "https://export.arxiv.org/api/query"
