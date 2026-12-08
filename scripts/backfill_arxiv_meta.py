#!/usr/bin/env python
"""Lap tac gia + chu de (arxiv_category) cho bai arXiv da import truoc day.

Bai import cu co authors / arxiv_category = NULL. Script nay hoi arXiv API mot lan
roi dien vao cho trong. Chi dien cot dang NULL, khong ghi de, khong dung cot nao khac.

Cach chay (tu thu muc goc repo, can DATABASE_URL trong .env):
    python scripts/backfill_arxiv_meta.py            # dry-run: chi in ra, KHONG ghi DB
    python scripts/backfill_arxiv_meta.py --apply    # ghi that vao DB
    python scripts/backfill_arxiv_meta.py --batch 25 # so id moi lan goi arXiv (mac dinh 50)

Phep lich su voi arXiv: toi da 50 id / lan goi, nghi 3 giay giua hai lan,
User-Agent la routes.ARXIV_USER_AGENT.
"""

from __future__ import annotations

import argparse
import asyncio
import re
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.api.paper_meta import arxiv_id_of  # noqa: E402

ARXIV_QUERY_URL = "https://export.arxiv.org/api/query"
SLEEP_SECONDS = 3
NS = {"a": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}
VERSION_RE = re.compile(r"v\d+$")


def check_url(url: str) -> None:
    """Chi chay voi Postgres; URL khac (sqlite, rong...) -> thoat."""
    if not (url.startswith("postgres://") or url.startswith("postgresql://")):
        raise SystemExit("DATABASE_URL phai bat dau bang postgres:// hoac postgresql://")


def parse_feed(xml_text: str) -> dict[str, tuple[str | None, str | None]]:
    """Atom feed -> {arxiv id khong co vN: (tac gia noi bang ', ', chu de chinh)}."""
    out: dict[str, tuple[str | None, str | None]] = {}
    for entry in ET.fromstring(xml_text).findall("a:entry", NS):
        raw_id = (entry.findtext("a:id", default="", namespaces=NS) or "").strip()
        if not raw_id:
            continue
        aid = VERSION_RE.sub("", raw_id.rsplit("/abs/", 1)[-1])
        names = [" ".join((a.findtext("a:name", default="", namespaces=NS) or "").split()) for a in entry.findall("a:author", NS)]
        authors = ", ".join(n for n in names if n) or None
        node = entry.find("arxiv:primary_category", NS)
        category = ((node.get("term") or "").strip() if node is not None else "") or None
        out[aid] = (authors, category)
    return out


def batches(ids: list[str], size: int) -> list[list[str]]:
    """Cat danh sach thanh cac lo <= size phan tu (giu thu tu)."""
    size = max(1, size)
    return [ids[i : i + size] for i in range(0, len(ids), size)]


def plan_updates(rows: list[dict], meta: dict[str, tuple[str | None, str | None]]) -> list[tuple[str, str | None, str | None]]:
    """(paper_id, authors, category) can ghi; chi cot dang NULL, bo qua row khong co gi de dien."""
    plan: list[tuple[str, str | None, str | None]] = []
    for row in rows:
        aid = arxiv_id_of(row)
        if aid is None:
            continue
        aid = VERSION_RE.sub("", aid)
        authors, category = meta.get(aid, (None, None))
        new_authors = authors if row.get("authors") is None else None
        new_category = category if row.get("arxiv_category") is None else None
        if new_authors is None and new_category is None:
            continue
        plan.append((row["paper_id"], new_authors, new_category))
    return plan


def fetch_meta(ids: list[str], user_agent: str, batch: int = 50) -> dict[str, tuple[str | None, str | None]]:
    """Goi arXiv API tung lo, nghi SLEEP_SECONDS giua cac lo."""
    import httpx

    meta: dict[str, tuple[str | None, str | None]] = {}
    chunks = batches(ids, batch)
    for i, chunk in enumerate(chunks):
        if i:
            time.sleep(SLEEP_SECONDS)
        r = httpx.get(
            ARXIV_QUERY_URL,
            params={"id_list": ",".join(chunk), "max_results": len(chunk)},
            headers={"User-Agent": user_agent},
            timeout=20,
            follow_redirects=True,
        )
        r.raise_for_status()
        meta.update(parse_feed(r.text))
        print(f"  lo {i + 1}/{len(chunks)}: {len(chunk)} id", flush=True)
    return meta



async def _run(apply: bool, batch: int) -> None:
    from app.storage.repository import close_pool, get_pool

    pool = await get_pool()
    try:
        await _work(pool, apply, batch)
    finally:
        await close_pool()  # script ngan: dong pool de khong treo ket noi toi Supabase


async def _work(pool, apply: bool, batch: int) -> None:
    from app.api.routes import ARXIV_USER_AGENT

    async with pool.acquire() as conn:
        records = await conn.fetch(
            "SELECT paper_id, arxiv_id, authors, arxiv_category FROM papers "
            "WHERE status = 'ready' AND (arxiv_id IS NOT NULL OR paper_id LIKE 'arxiv-%') "
            "AND (authors IS NULL OR arxiv_category IS NULL) ORDER BY paper_id"
        )
    rows = [dict(r) for r in records]
    ids = sorted({VERSION_RE.sub("", aid) for aid in (arxiv_id_of(r) for r in rows) if aid})
    print(f"{len(rows)} bai thieu metadata, {len(ids)} arXiv id hop le.")
    if not ids:
        return

    meta = await asyncio.to_thread(fetch_meta, ids, ARXIV_USER_AGENT, batch)
    plan = plan_updates(rows, meta)
    for paper_id, authors, category in plan:
        print(f"  {paper_id:<28} {(authors or '-')[:50]:<50} {category or '-'}")
    print(f"Se cap nhat {len(plan)} bai.")

    if not apply:
        print("Dry-run: chua ghi gi. Them --apply de ghi that.")
        return
    async with pool.acquire() as conn:
        for paper_id, authors, category in plan:
            await conn.execute(
                "UPDATE papers SET authors = COALESCE(authors, $2), "
                "arxiv_category = COALESCE(arxiv_category, $3) WHERE paper_id = $1",
                paper_id,
                authors,
                category,
            )
    print(f"Da cap nhat {len(plan)} bai")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--apply", action="store_true", help="ghi that vao DB (mac dinh: dry-run)")
    parser.add_argument("--batch", type=int, default=50, help="so id moi lan goi arXiv (toi da 50)")
    args = parser.parse_args()
    batch = max(1, min(args.batch, 50))

    from app.config import settings  # import tre: app.config co side effect (HF_HOME...)

    check_url(settings.database_url)
    asyncio.run(_run(args.apply, batch))


if __name__ == "__main__":
    main()
