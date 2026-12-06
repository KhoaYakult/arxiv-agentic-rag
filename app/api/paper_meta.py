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
