"""Helper thuan (khong DB, khong mang) cho metadata bai bao: ma arXiv, tom tat."""

from __future__ import annotations

import re
from collections.abc import Mapping

# Giong ARXIV_ID_RE trong routes.py (dinh dang moi YYMM.NNNNN, co the kem vN).
ARXIV_ID_RE = re.compile(r"^\d{4}\.\d{4,5}(v\d+)?$")
ARXIV_PREFIX = "arxiv-"


def arxiv_id_of(row: Mapping) -> str | None:
    """Ma arXiv cua 1 row papers: cot arxiv_id neu co, khong thi phan sau 'arxiv-' cua paper_id.
    Chi tra ve khi khop ARXIV_ID_RE (paper_id 'arxiv-foo' do admin tu dat -> None)."""
    candidate = row.get("arxiv_id")
    if not candidate:
        pid = str(row.get("paper_id") or "")
        candidate = pid[len(ARXIV_PREFIX):] if pid.startswith(ARXIV_PREFIX) else None
    return candidate if candidate and ARXIV_ID_RE.fullmatch(candidate) else None


PAGE_MARKER_RE = re.compile(r"<!--\s*page:\d+\s*-->")
# Parser hay giu markup quanh chu dau: "## **Abstract** ...", "**_Abstract_ — ...".
# (?![^\W_]) sau 'abstract' (nhu \b nhung '_' khong tinh la chu) de khong an nham "Abstraction ..."; markup sau dau ccham/gach cung bi bo.
LEADING_HEADING_RE = re.compile(r"^[#*_\s]*abstract(?![^\W_])[#*_\s]*[.:—–-]?[#*_\s]*", re.IGNORECASE)
# Markup con sot trong than van (UI hien plain text): tag HTML, **/__ , *x* / _x_ quanh tu.
HTML_TAG_RE = re.compile(r"</?[A-Za-z][^>]*>")
BOLD_RE = re.compile(r"\*\*|(?<!\w)__|__(?!\w)")
# Chi bo dau khi no cham ranh gioi tu o phia ngoai: snake_case_name va a*b giu nguyen.
STAR_EMPH_RE = re.compile(r"(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])")
UNDER_EMPH_RE = re.compile(r"(?<!\w)_(?=\S)([^_\n]+?)(?<=\S)_(?!\w)")


def _strip_inline_markup(text: str) -> str:
    text = HTML_TAG_RE.sub("", text)
    text = BOLD_RE.sub("", text)
    text = STAR_EMPH_RE.sub(r"\1", text)
    return UNDER_EMPH_RE.sub(r"\1", text)


def clean_abstract(text: str | None, limit: int = 1500) -> str | None:
    """Tom tat hien tren UI tu text muc Abstract: bo marker trang, gop khoang trang,
    bo chu 'Abstract' o dau, cat <= limit ky tu o ranh gioi cau (khong co -> them '…')."""
    if not text:
        return None
    t = " ".join(PAGE_MARKER_RE.sub(" ", text).split())
    t = LEADING_HEADING_RE.sub("", t)
    t = " ".join(_strip_inline_markup(t).split())
    if not t:
        return None
    if len(t) <= limit:
        return t
    cut = t[:limit]
    end = max(cut.rfind(". "), cut.rfind("? "), cut.rfind("! "), cut.rfind(".") if cut.endswith(".") else -1)
    if end >= limit // 2:
        return cut[: end + 1].strip()
    return cut + "…"


def abstract_preview(text: str | None, limit: int = 180) -> str | None:
    """Mot dong tom tat cho danh sach: abstract da lam sach, cat o ranh gioi tu + '…'."""
    clean = clean_abstract(text, limit=10_000)
    if not clean:
        return None
    if len(clean) <= limit:
        return clean
    cut = clean[:limit].rsplit(" ", 1)[0].rstrip(" ,;:.")
    return cut + "…"
