"""
app/storage/repository.py
===========================
Postgres (Supabase) repository layer - nguon su that duy nhat cho papers/
sections/chunks, thay the 3 thu rai rac cua Phase 1 (data/papers_registry.json,
ChromaDB qua app/indexing/vector_store.py, BM25 pickle qua
app/indexing/bm25_store.py - ca 3 file/co che nay da bi xoa, xem
git history neu can xem lai).

Truoc khi dung module nay: chay db/schema.sql qua Supabase SQL Editor.
"""

import asyncio
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

import asyncpg
from pgvector.asyncpg import register_vector

from app.config import settings
from app.ingestion.chunker import ChildChunk, ParentSection

_pool: asyncpg.Pool | None = None
_pool_lock = asyncio.Lock()


async def _register_vector_codec(conn: asyncpg.Connection) -> None:
    """Day asyncpg biet convert Python list[float] <-> Postgres `vector` type.

    QUAN TRONG: Supabase cai extension pgvector vao schema `extensions`,
    KHONG PHAI `public` (khac mac dinh cua thu vien pgvector - register_vector()
    mac dinh schema='public'). DDL trong db/schema.sql van chay duoc vi
    search_path cua Supabase da bao gom `extensions`, nhung ham nay lookup
    type theo schema chi dinh ro rang nen phai truyen tay - thieu dong nay se
    loi "unknown type: public.vector" du extension da bat va bang da tao xong.

    Luu y: doc lai (SELECT) cot embedding se tra ve pgvector.Vector, khong
    phai list[float] thuan - goi .to_list() khi can list thuan tuy."""
    await register_vector(conn, schema="extensions")


async def get_pool() -> asyncpg.Pool:
    """Lazy singleton connection pool - goi 1 lan, tai su dung xuyen suot app.

    Khoa: trang thu vien goi /papers va /me cung luc, may vua bat thi ca hai deu thay _pool rong;
    khong khoa thi mo 2 pool va bo roi 1 cai (ket noi thua, ton thoi gian)."""
    global _pool
    if _pool is None:
        async with _pool_lock:
            if _pool is not None:
                return _pool
            if not settings.database_url:
                raise ValueError(
                    "DATABASE_URL chua duoc cau hinh trong .env! "
                    "Lay connection string tu Supabase: Project -> Connect -> URI."
                )
            _pool = await asyncpg.create_pool(
                settings.database_url,
                min_size=1,
                max_size=5,
                init=_register_vector_codec,
            )
    return _pool


async def ping() -> None:
    """Chay `SELECT 1` qua pool - dung cho GET /health/db (va cron giu Supabase free
    khong bi auto-pause sau 7 ngay khong hoat dong). Nem exception neu DB khong toi duoc."""
    pool = await get_pool()
    await pool.fetchval("SELECT 1")


async def close_pool() -> None:
    """Dong pool luc app shutdown (goi trong FastAPI lifespan)."""
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None


# ─────────────────────────────────────────────────────────────────────────────
# PAPERS
# ─────────────────────────────────────────────────────────────────────────────

async def upsert_paper(
    paper_id: str,
    title: str,
    filename: str,
    file_hash: str | None = None,
    num_pages: int | None = None,
    status: str = "processing",
    uploaded_by: str | None = None,
    authors: str | None = None,
    arxiv_id: str | None = None,
    arxiv_category: str | None = None,
) -> None:
    """Tao moi hoac cap nhat 1 paper (upsert de ho tro re-upload cung paper_id).

    created_at duoc dat lai = now() khi re-upload: GET /papers/{id}/status dung
    created_at de phat hien job 'processing' bi ket >15 phut - neu giu created_at
    cu thi re-upload 1 paper 'failed' cu se bi danh dau failed ngay lap tuc.
    has_pdf dat lai false: PDF cu tren Storage se duoc ghi de sau khi index lai xong.
    uploaded_by = user id nguoi them bai (Phase 2.6); None = bai cu, chi admin xoa.
    Khi ghi de row da co chu (uploaded_by khac NULL) thi GIU chu cu, khong bao gio doi chu.
    authors/arxiv_id/arxiv_category: None khong xoa gia tri cu (COALESCE)."""
    pool = await get_pool()
    await pool.execute(
        """
        INSERT INTO papers (paper_id, title, filename, file_hash, num_pages, status, uploaded_by, authors, arxiv_id, arxiv_category)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (paper_id) DO UPDATE SET
            title = EXCLUDED.title,
            filename = EXCLUDED.filename,
            file_hash = EXCLUDED.file_hash,
            num_pages = EXCLUDED.num_pages,
            status = EXCLUDED.status,
            uploaded_by = COALESCE(papers.uploaded_by, EXCLUDED.uploaded_by),
            authors = COALESCE(EXCLUDED.authors, papers.authors),
            arxiv_id = COALESCE(EXCLUDED.arxiv_id, papers.arxiv_id),
            arxiv_category = COALESCE(EXCLUDED.arxiv_category, papers.arxiv_category),
            has_pdf = false,
            created_at = now()
        """,
        paper_id, title, filename, file_hash, num_pages, status, uploaded_by, authors, arxiv_id, arxiv_category,
    )


async def set_paper_status(paper_id: str, status: str, num_chunks: int | None = None) -> None:
    """Cap nhat trang thai xu ly - dung cho /upload BackgroundTasks polling (viec sau)."""
    pool = await get_pool()
    if num_chunks is None:
        await pool.execute("UPDATE papers SET status = $2 WHERE paper_id = $1", paper_id, status)
    else:
        await pool.execute(
            "UPDATE papers SET status = $2, num_chunks = $3 WHERE paper_id = $1",
            paper_id, status, num_chunks,
        )


async def set_has_pdf(paper_id: str, has_pdf: bool) -> None:
    """Danh dau paper da co (hoac mat) PDF goc tren Supabase Storage."""
    pool = await get_pool()
    await pool.execute("UPDATE papers SET has_pdf = $2 WHERE paper_id = $1", paper_id, has_pdf)


async def get_paper_by_hash(file_hash: str) -> dict | None:
    """Dung de dedup upload: file da parse roi thi khong lam lai."""
    pool = await get_pool()
    row = await pool.fetchrow("SELECT * FROM papers WHERE file_hash = $1", file_hash)
    return dict(row) if row else None


async def clear_stale_file_hash(paper_id: str) -> None:
    """
    Go claim file_hash cua 1 paper dang 'processing'/'failed' (KHONG PHAI
    'ready') - goi truoc khi /upload ghi 1 row moi cung file_hash do, vi
    `papers.file_hash` la UNIQUE tren TOAN BANG (db/schema.sql), khong scope
    rieng theo status='ready'. Neu khong go truoc, insert row moi se dam vao
    asyncpg.exceptions.UniqueViolationError (bug tim thay khi review Task 3
    dedup: "fresh upload" fallback cho paper cu 'failed' bi crash 500 thay vi
    thanh cong).

    Dieu kien `status != 'ready'` trong WHERE la an toan-kep (defense in
    depth): neu paper vua chuyen sang 'ready' dung luc ham nay chay (race
    hiem), no se KHONG bi xoa file_hash - dung, vi khi do no dang giu 1 ban
    index that su, khong phai stale claim.
    """
    pool = await get_pool()
    await pool.execute(
        "UPDATE papers SET file_hash = NULL WHERE paper_id = $1 AND status != 'ready'",
        paper_id,
    )


async def get_paper(paper_id: str) -> dict | None:
    pool = await get_pool()
    row = await pool.fetchrow("SELECT * FROM papers WHERE paper_id = $1", paper_id)
    return dict(row) if row else None


async def list_papers() -> list[dict]:
    """Chi tra paper status='ready'. Tu khi /upload chay nen (BackgroundTasks),
    paper 'processing'/'failed' se ton tai that trong bang mot khoang thoi
    gian - loc o day de khong cho UI chon phai paper chua index xong.
    Moi row co them abstract_text: 4000 ky tu dau cua muc dau tien co chu 'abstract' (hoac NULL);
    danh sach chi can doan dau, khong keo ca muc ve."""
    pool = await get_pool()
    rows = await pool.fetch(
        """
        SELECT p.*, a.text AS abstract_text
        FROM papers p
        LEFT JOIN LATERAL (
            SELECT left(s.text, 4000) AS text FROM sections s
            WHERE s.paper_id = p.paper_id AND s.name ILIKE '%abstract%'
            ORDER BY s.id LIMIT 1
        ) a ON true
        WHERE p.status = 'ready'
        ORDER BY p.created_at DESC
        """
    )
    return [dict(r) for r in rows]


async def delete_paper(paper_id: str) -> None:
    """Xoa 1 paper - CASCADE tu xoa sections/chunks/paper_cards lien quan (schema.sql)."""
    pool = await get_pool()
    await pool.execute("DELETE FROM papers WHERE paper_id = $1", paper_id)


# ─────────────────────────────────────────────────────────────────────────────
# SECTIONS
# ─────────────────────────────────────────────────────────────────────────────

async def get_abstract_text(paper_id: str) -> str | None:
    """Text cua muc dau tien ten co chu 'abstract' (khong phan biet hoa thuong); None neu khong co."""
    pool = await get_pool()
    return await pool.fetchval(
        "SELECT text FROM sections WHERE paper_id = $1 AND name ILIKE '%abstract%' ORDER BY id LIMIT 1",
        paper_id,
    )


async def list_showcase_candidates(limit: int = 24) -> list[dict]:
    """Bai 'ready' co the la bai arXiv (cot arxiv_id hoac paper_id 'arxiv-...'), moi nhat truoc.
    Route loc lai bang arxiv_id_of; chi lay cot can cho trang cong khai."""
    pool = await get_pool()
    rows = await pool.fetch(
        """
        SELECT paper_id, arxiv_id, title FROM papers
        WHERE status = 'ready' AND (arxiv_id IS NOT NULL OR paper_id LIKE 'arxiv-%')
        ORDER BY created_at DESC LIMIT $1
        """,
        limit,
    )
    return [dict(r) for r in rows]


async def insert_sections(paper_id: str, sections: list[ParentSection]) -> dict[str, int]:
    """
    Ghi danh sach ParentSection, tra ve map {section_id (string, vd "sec_0") ->
    id (int, primary key trong Postgres)} de insert_chunks() dung lam FK.

    Day la lan dau ParentSection thuc su duoc luu lai (Phase 1 tao ra roi vut
    di ngay).
    """
    if not sections:
        return {}

    pool = await get_pool()
    section_pk_map: dict[str, int] = {}
    async with pool.acquire() as conn, conn.transaction():
        for sec in sections:
            pk = await conn.fetchval(
                """
                INSERT INTO sections (paper_id, section_id, name, text, page_start, page_end)
                VALUES ($1, $2, $3, $4, $5, $6)
                ON CONFLICT (paper_id, section_id) DO UPDATE SET
                    name = EXCLUDED.name, text = EXCLUDED.text,
                    page_start = EXCLUDED.page_start, page_end = EXCLUDED.page_end
                RETURNING id
                """,
                paper_id, sec.section_id, sec.section_name, sec.text,
                sec.page_start, sec.page_end,
            )
            section_pk_map[sec.section_id] = pk
    return section_pk_map


# ─────────────────────────────────────────────────────────────────────────────
# CHUNKS
# ─────────────────────────────────────────────────────────────────────────────

async def insert_chunks(
    paper_id: str,
    chunks: list[ChildChunk],
    embeddings: list[list[float]] | None,
    section_pk_map: dict[str, int],
) -> None:
    """
    Ghi ChildChunk + embedding trong 1 transaction (fts tu sinh boi Postgres
    qua GENERATED ALWAYS, khong can truyen). Day la buoc thay the 2 lan ghi
    tach roi cua Phase 1 (add_child_chunks() vao ChromaDB + build_index() vao
    BM25 pickle rieng) - gop lam 1 de khong con nguy co lech du lieu giua
    dense va sparse index (bug #6 cua Phase 1).

    ChildChunk gio da co page_num/char_start/char_end/level (chunker.py da
    page-aware, xem app/ingestion/chunker.py::create_child_chunks) - cac cot
    nay chi con NULL neu parser.py roi vao nhanh fallback fitz thuan (khong
    chen duoc marker trang).
    """
    if not chunks:
        return
    if embeddings is None:  # vector duoc dien dan sau, xem app/ingestion/pipeline.py
        embeddings = [None] * len(chunks)
    if len(chunks) != len(embeddings):
        raise ValueError(
            f"So chunks ({len(chunks)}) khong khop so embeddings ({len(embeddings)})"
        )

    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        for chunk, embedding in zip(chunks, embeddings, strict=True):
            section_pk = section_pk_map.get(chunk.parent_section_id)
            await conn.execute(
                """
                INSERT INTO chunks (
                    chunk_id, paper_id, section_pk, text, is_table, embedding,
                    page_num, char_start, char_end, level
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                ON CONFLICT (chunk_id) DO UPDATE SET
                    text = EXCLUDED.text,
                    is_table = EXCLUDED.is_table,
                    embedding = EXCLUDED.embedding,
                    page_num = EXCLUDED.page_num,
                    char_start = EXCLUDED.char_start,
                    char_end = EXCLUDED.char_end,
                    level = EXCLUDED.level
                """,
                chunk.chunk_id, paper_id, section_pk, chunk.text, chunk.is_table, embedding,
                chunk.page_num, chunk.char_start, chunk.char_end, chunk.level,
            )


async def clear_index(paper_id: str) -> None:
    """Xoa doan + section cu truoc khi nap lai 1 paper_id: bai moi khong duoc lan doan cua lan truoc."""
    pool = await get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await conn.execute("DELETE FROM chunks WHERE paper_id = $1", paper_id)
        await conn.execute("DELETE FROM sections WHERE paper_id = $1", paper_id)


async def index_progress(paper_id: str) -> tuple[int, int]:
    """(tong so doan, so doan da co vector)."""
    pool = await get_pool()
    row = await pool.fetchrow(
        "SELECT count(*) AS total, count(embedding) AS done FROM chunks WHERE paper_id = $1", paper_id
    )
    return row["total"], row["done"]


async def chunks_without_embedding(paper_id: str, limit: int) -> list[tuple[int, str]]:
    pool = await get_pool()
    rows = await pool.fetch(
        "SELECT id, text FROM chunks WHERE paper_id = $1 AND embedding IS NULL ORDER BY id LIMIT $2",
        paper_id, limit,
    )
    return [(r["id"], r["text"]) for r in rows]


async def set_embeddings(chunk_pks: list[int], embeddings: list[list[float]]) -> None:
    """Ghi vector cho ca lo trong 1 transaction (executemany cua asyncpg: duoc ca hoac khong gi)."""
    pool = await get_pool()
    await pool.executemany(
        "UPDATE chunks SET embedding = $2 WHERE id = $1", list(zip(chunk_pks, embeddings, strict=True))
    )


async def mark_ready(paper_id: str, num_chunks: int, has_pdf: bool) -> None:
    """'ready' va has_pdf trong MOT lenh: web thay bai san sang la mo duoc PDF ngay."""
    pool = await get_pool()
    await pool.execute(
        "UPDATE papers SET status = 'ready', num_chunks = $2, has_pdf = $3 WHERE paper_id = $1",
        paper_id, num_chunks, has_pdf,
    )


# ─────────────────────────────────────────────────────────────────────────────
# HYBRID SEARCH - dense (pgvector) + sparse (Postgres FTS) + RRF
#
# reciprocal_rank_fusion() song o day (chuyen tu app/indexing/hybrid_retriever.py,
# file da bi xoa cung Phase 1) vi day la noi
# duy nhat con goi no. Ham khong quan tam nguon goc ranking (BM25 hay Postgres
# FTS), chi can dict co key {chunk_id, dense_rank} hoac {chunk_id, bm25_rank}.
# Giu nguyen ten key "bm25_rank" du gio la Postgres FTS (khong phai BM25 that) -
# fusion la thuat toan generic tren 2 danh sach rank, khong phu thuoc cach tinh
# diem cu the.
# ─────────────────────────────────────────────────────────────────────────────

def reciprocal_rank_fusion(
    dense_results: list[dict],
    bm25_results: list[dict],
    k: int = 60,
) -> list[dict]:
    """
    Reciprocal Rank Fusion (RRF): Gop 2 danh sach xep hang tu Dense va BM25
    thanh 1 danh sach thong nhat bang cong thuc:

        RRF_score(doc) = sum over each list: 1 / (k + rank_in_that_list)

    k = 60 la gia tri mac dinh tu bai bao goc cua RRF (Cormack et al., 2009).
    Gia tri nay giam thieu anh huong cua nhung vi tri hang dau qua cao.

    Args:
        dense_results: Ket qua tu Dense Vector Search (co key 'chunk_id', 'dense_rank').
        bm25_results:  Ket qua tu BM25 Search (co key 'chunk_id', 'bm25_rank').
        k: Hang so lam mo RRF (mac dinh 60).

    Returns:
        list[dict]: Danh sach da duoc gop va sap xep theo RRF score giam dan,
                    moi item co them 'rrf_score' va 'rrf_rank'.
    """
    rrf_scores: dict[str, float] = {}
    chunk_data: dict[str, dict] = {}

    for item in dense_results:
        cid = item["chunk_id"]
        rank = item["dense_rank"]
        rrf_scores[cid] = rrf_scores.get(cid, 0.0) + 1.0 / (k + rank)
        chunk_data[cid] = item.copy()

    for item in bm25_results:
        cid = item["chunk_id"]
        rank = item["bm25_rank"]
        rrf_scores[cid] = rrf_scores.get(cid, 0.0) + 1.0 / (k + rank)
        if cid not in chunk_data:
            chunk_data[cid] = item.copy()

    sorted_ids = sorted(rrf_scores, key=lambda x: rrf_scores[x], reverse=True)

    results = []
    for rank, cid in enumerate(sorted_ids, 1):
        item = chunk_data[cid]
        item["rrf_score"] = round(rrf_scores[cid], 6)
        item["rrf_rank"] = rank
        results.append(item)

    return results


_DENSE_SEARCH_SQL = """
    SELECT c.chunk_id, c.paper_id, c.text, c.is_table, c.page_num,
           COALESCE(s.name, 'Unknown section') AS parent_section_name
    FROM chunks c
    LEFT JOIN sections s ON s.id = c.section_pk
    WHERE c.paper_id = $1
    ORDER BY c.embedding <=> $2
    LIMIT $3
"""

# Sparse = OR cua cac lexeme trong cau hoi (khong phai AND nhu websearch_to_tsquery):
# cau hoi tu nhien dai 15-20 tu, AND tat ca -> 0 ket qua tren 21/21 golden question
# (xem eval/results/2026-10-24_baseline.md). plainto_tsquery() da stem + bo stopword
# + khong bao gio loi cu phap voi ky tu la (khac to_tsquery); doi toan tu `&` -> `|`
# tren dang text cua tsquery (lexeme khong chua khoang trang nen ' & ' chi la toan tu).
# Cau hoi toan stopword -> tsquery rong -> `@@` khong khop gi (chi NOTICE, khong loi).
# ts_rank_cd van xep chunk khop nhieu/hiem tu len truoc.
_SPARSE_SEARCH_SQL = """
    WITH q AS (
        SELECT replace(plainto_tsquery('english', $2)::text, ' & ', ' | ')::tsquery AS tsq
    )
    SELECT c.chunk_id, c.paper_id, c.text, c.is_table, c.page_num,
           COALESCE(s.name, 'Unknown section') AS parent_section_name
    FROM chunks c
    CROSS JOIN q
    LEFT JOIN sections s ON s.id = c.section_pk
    WHERE c.paper_id = $1 AND c.fts @@ q.tsq
    ORDER BY ts_rank_cd(c.fts, q.tsq) DESC
    LIMIT $3
"""


async def dense_search(paper_id: str, query_embedding: list[float], top_k: int = 20) -> list[dict]:
    """Tim theo ngu nghia bang pgvector cosine distance (`<=>`, can HNSW index)."""
    pool = await get_pool()
    rows = await pool.fetch(_DENSE_SEARCH_SQL, paper_id, query_embedding, top_k)
    return [{**dict(r), "dense_rank": i} for i, r in enumerate(rows, start=1)]


async def sparse_search(paper_id: str, query_text: str, top_k: int = 20) -> list[dict]:
    """Tim theo tu khoa bang Postgres full-text search (thay `rank_bm25` cua Phase 1).
    Semantics OR tren cac lexeme cua cau hoi (xem _SPARSE_SEARCH_SQL)."""
    if not query_text.strip():
        return []
    pool = await get_pool()
    rows = await pool.fetch(_SPARSE_SEARCH_SQL, paper_id, query_text, top_k)
    return [{**dict(r), "bm25_rank": i} for i, r in enumerate(rows, start=1)]


async def hybrid_search(
    paper_id: str,
    query_text: str,
    query_embedding: list[float],
    top_k: int = 20,
    sparse_query_text: str | None = None,
) -> list[dict]:
    """
    Dense + sparse chay song song (asyncio.gather), gop bang RRF. Tra ve
    top_k ung vien da fuse - chua rerank (buoc rerank van la
    app/indexing/reranker.py, khong doi, khong quan tam data tu dau ra).

    sparse_query_text: cau dung RIENG cho nhanh tu khoa (vd ban dich tieng Anh cua cau hoi
    tieng Viet - full-text search khong bac cau duoc 2 ngon ngu). None = dung query_text.
    """
    dense_results, sparse_results = await asyncio.gather(
        dense_search(paper_id, query_embedding, top_k),
        sparse_search(paper_id, sparse_query_text or query_text, top_k),
    )
    fused = reciprocal_rank_fusion(dense_results, sparse_results)
    return fused[:top_k]
