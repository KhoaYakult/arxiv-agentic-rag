"""Helper thuan cho metadata bai bao (khong DB, khong mang)."""

from app.api.paper_meta import arxiv_id_of


class TestArxivIdOf:
    def test_column_wins(self):
        assert arxiv_id_of({"paper_id": "x-1", "arxiv_id": "2401.15884"}) == "2401.15884"

    def test_from_paper_id_prefix(self):
        assert arxiv_id_of({"paper_id": "arxiv-1706.03762", "arxiv_id": None}) == "1706.03762"

    def test_version_suffix_kept(self):
        assert arxiv_id_of({"paper_id": "arxiv-2401.15884v2"}) == "2401.15884v2"

    def test_upload_is_none(self):
        assert arxiv_id_of({"paper_id": "my-paper-1a2b3c", "arxiv_id": None}) is None

    def test_fake_arxiv_prefix_is_none(self):
        # admin co the tu dat paper_id "arxiv-foo": khong phai bai arXiv that
        assert arxiv_id_of({"paper_id": "arxiv-foo"}) is None
        assert arxiv_id_of({"paper_id": "arxiv-"}) is None

    def test_bad_column_value_is_none(self):
        assert arxiv_id_of({"paper_id": "p", "arxiv_id": "../etc"}) is None
