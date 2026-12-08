"""Helper thuan cho metadata bai bao (khong DB, khong mang)."""

from app.api.paper_meta import abstract_preview, arxiv_id_of, clean_abstract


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


class TestCleanAbstract:
    def test_none_and_blank(self):
        assert clean_abstract(None) is None
        assert clean_abstract("  \n <!-- page:2 --> ") is None

    def test_strips_page_markers_and_whitespace(self):
        assert clean_abstract("We  propose\n<!-- page:1 -->a model.") == "We propose a model."

    def test_drops_leading_heading_word(self):
        assert clean_abstract("Abstract. We propose X.") == "We propose X."
        assert clean_abstract("ABSTRACT — We propose X.") == "We propose X."

    def test_drops_markdown_around_heading_word(self):
        # dang that parser tra ve tren PDF mau / eval
        assert clean_abstract("## **Abstract** The dominant models.") == "The dominant models."
        assert clean_abstract("**_Abstract_ — We present X.") == "We present X."

    def test_real_parser_outputs(self):
        assert clean_abstract("**Abstract.** We present X.") == "We present X."
        assert clean_abstract("**Abstract—**This paper…") == "This paper…"
        assert clean_abstract("_**Abstract**_ **—** We…") == "We…"

    def test_word_starting_with_abstract_is_kept(self):
        assert clean_abstract("Abstraction layers…") == "Abstraction layers…"

    def test_strips_inline_markup_from_body(self):
        out = clean_abstract("We use **bold** and _italic_ and *star* with x<sup>2</sup> <b class=\"a\">ok</b>.")
        assert out == "We use bold and italic and star with x2 ok."

    def test_keeps_identifiers_and_math(self):
        assert clean_abstract("We call snake_case_name and a*b = c.") == "We call snake_case_name and a*b = c."

    def test_cuts_at_sentence_boundary(self):
        text = ("First sentence here. " * 100).strip()
        out = clean_abstract(text, limit=100)
        assert len(out) <= 100 and out.endswith(".")

    def test_no_boundary_adds_ellipsis(self):
        out = clean_abstract("x" * 300, limit=100)
        assert out == "x" * 100 + "…"


class TestAbstractPreview:
    def test_none(self):
        assert abstract_preview(None) is None
        assert abstract_preview("   ") is None

    def test_short_kept(self):
        assert abstract_preview("Abstract. We propose X.") == "We propose X."

    def test_cut_at_word(self):
        out = abstract_preview("word " * 100, limit=40)
        assert len(out) <= 41 and out.endswith("…") and not out[:-1].endswith(" ")
