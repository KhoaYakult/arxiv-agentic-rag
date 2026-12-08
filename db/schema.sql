-- ArXiv Agentic RAG - Phase 2 schema (Supabase Postgres + pgvector)
--
-- Chay 1 lan qua Supabase SQL Editor (Project -> SQL Editor -> New query -> paste -> Run).
-- Idempotent: dung IF NOT EXISTS xuyen suot, chay lai nhieu lan khong loi.
--
-- Xem docs/2-LO-TRINH.md muc 2.2 "Phase 2" de biet ly do cac quyet dinh (vi sao paper_id
-- la text PK thay vi UUID, vi sao chunks co ca embedding lan fts trong 1 bang, ...)

CREATE EXTENSION IF NOT EXISTS vector;

-- ─────────────────────────────────────────────────────────────────────────────
-- USERS - tai khoan Google (Supabase Auth), tao khi lan dau dang nhap (Phase 2.6)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS users (
    id           UUID PRIMARY KEY,                 -- = sub trong JWT Supabase
    email        TEXT NOT NULL,
    name         TEXT,
    avatar_url   TEXT,
    blocked      BOOLEAN NOT NULL DEFAULT false,   -- khoa tai khoan: UPDATE users SET blocked = true WHERE email = '...'
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────────────────────────────────────────
-- PAPERS - thay the data/papers_registry.json
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS papers (
    paper_id    TEXT PRIMARY KEY,           -- slug, vd "cortex_ode_2023" - giu nguyen
                                             -- convention hien tai cua app (khong doi
                                             -- sang UUID de khoi phai sua moi cho dang
                                             -- dung paper_id lam string xuyen suot code)
    title       TEXT NOT NULL,
    authors     TEXT,
    arxiv_id    TEXT,
    arxiv_category TEXT,                    -- chu de chinh arXiv (vd 'cs.CL'), dung de loc danh sach; NULL = bai tai len
    filename    TEXT NOT NULL,
    file_hash   TEXT UNIQUE,                -- sha256 file PDF, dung de dedup upload
    num_pages   INTEGER,
    num_chunks  INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL DEFAULT 'processing'
                CHECK (status IN ('processing', 'ready', 'failed')),
    has_pdf     BOOLEAN NOT NULL DEFAULT false, -- da luu PDF goc len Supabase Storage chua
    uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL, -- nguoi upload (NULL = paper cu/arXiv chung)
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- DB tao truoc 2026-10-25 chua co cot has_pdf (CREATE TABLE IF NOT EXISTS khong them cot).
ALTER TABLE papers ADD COLUMN IF NOT EXISTS has_pdf BOOLEAN NOT NULL DEFAULT false;
-- DB tao truoc 2026-12-04 chua co cot uploaded_by (migration db/migrations/2026-12-04_accounts.sql).
ALTER TABLE papers ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- SECTIONS - ParentSection, thay the "duoc tao roi vut di" hien tai
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS sections (
    id          BIGSERIAL PRIMARY KEY,
    paper_id    TEXT NOT NULL REFERENCES papers(paper_id) ON DELETE CASCADE,
    section_id  TEXT NOT NULL,              -- vd "sec_0" - chi unique TRONG 1 paper,
                                             -- khong global-unique (giu nguyen convention
                                             -- cua chunker.py hien tai)
    name        TEXT NOT NULL,
    level       SMALLINT NOT NULL DEFAULT 0,
    text        TEXT NOT NULL,
    page_start  INTEGER,
    page_end    INTEGER,
    UNIQUE (paper_id, section_id)
);

CREATE INDEX IF NOT EXISTS sections_paper_id_idx ON sections (paper_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- CHUNKS - ChildChunk + dense vector + sparse FTS trong CUNG 1 bang.
-- Day la diem mau chot cua Phase 2: chunk, embedding, va sparse index duoc ghi
-- trong CUNG 1 transaction -> khong con class bug "BM25 mat du lieu paper cu"
-- (bug #6 cua Phase 1) vi khong con 2 store tach roi nhau nua.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS chunks (
    id          BIGSERIAL PRIMARY KEY,
    chunk_id    TEXT NOT NULL UNIQUE,       -- vd "{paper_id}_chk_3"
    paper_id    TEXT NOT NULL REFERENCES papers(paper_id) ON DELETE CASCADE,
    section_pk  BIGINT REFERENCES sections(id) ON DELETE SET NULL,
    text        TEXT NOT NULL,
    page_num    INTEGER,
    char_start  INTEGER,
    char_end    INTEGER,
    is_table    BOOLEAN NOT NULL DEFAULT FALSE,
    level       SMALLINT NOT NULL DEFAULT 0,   -- 0 = leaf chunk thuong,
                                                -- >0 = RAPTOR summary node (Phase 5) -
                                                -- tai dung bang nay, KHONG tao bang moi
    embedding   vector(768),                   -- Gemini gemini-embedding-001, MRL truncate 768
    fts         tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED
);

CREATE INDEX IF NOT EXISTS chunks_paper_id_idx ON chunks (paper_id);
CREATE INDEX IF NOT EXISTS chunks_embedding_hnsw_idx
    ON chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS chunks_fts_gin_idx ON chunks USING gin (fts);

-- ─────────────────────────────────────────────────────────────────────────────
-- PAPER_CARDS - tom tat + embedding cap do paper, dung cho Phase 4 (multi-paper
-- routing: chon top-3 paper lien quan truoc khi retrieve chunk trong tung paper)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS paper_cards (
    paper_id    TEXT PRIMARY KEY REFERENCES papers(paper_id) ON DELETE CASCADE,
    summary     TEXT NOT NULL,
    embedding   vector(768)
);

CREATE INDEX IF NOT EXISTS paper_cards_embedding_hnsw_idx
    ON paper_cards USING hnsw (embedding vector_cosine_ops);

-- ─────────────────────────────────────────────────────────────────────────────
-- CHECKPOINTER (LangGraph AsyncPostgresSaver)
-- Khong khai bao bang o day - AsyncPostgresSaver tu tao bang rieng cua no
-- (checkpoints, checkpoint_writes, checkpoint_blobs) qua `await saver.setup()`
-- goi 1 lan luc app khoi dong. Xem app/agent/rag_graph.py khi cutover.
-- ─────────────────────────────────────────────────────────────────────────────

-- ─────────────────────────────────────────────────────────────────────────────
-- THREADS / CHAT_MESSAGES - chat rieng tung nguoi dung theo tung paper (Phase 2.6).
-- thread_id do server tao (UUID); lich su hien thi nam o day, con memory cua LLM
-- van o checkpointer LangGraph (cung thread_id).
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS threads (
    thread_id  TEXT PRIMARY KEY,                   -- UUID do server tao
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    paper_id   TEXT NOT NULL REFERENCES papers(paper_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS threads_user_paper_idx ON threads (user_id, paper_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
    id         BIGSERIAL PRIMARY KEY,
    thread_id  TEXT NOT NULL REFERENCES threads(thread_id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content    TEXT NOT NULL,                      -- cau tra loi GIU NGUYEN [n]
    sources    JSONB NOT NULL DEFAULT '[]'::jsonb, -- dung thu tu [1]..[n]
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_thread_idx ON chat_messages (thread_id, id);

-- ─────────────────────────────────────────────────────────────────────────────
-- USAGE_EVENTS - dem luot hoi/nap de tinh quota theo ngay (Phase 2.6)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS usage_events (
    id         BIGSERIAL PRIMARY KEY,
    user_id    UUID REFERENCES users(id) ON DELETE SET NULL,  -- NULL = chu tai khoan da xoa, van tinh vao tran toan he thong
    kind       TEXT NOT NULL CHECK (kind IN ('ask', 'ingest')),
    status     TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usage_events_user_idx ON usage_events (user_id, kind, created_at);
CREATE INDEX IF NOT EXISTS usage_events_kind_idx ON usage_events (kind, created_at);

-- Xoa tai khoan KHONG duoc lam mat luot da dung (neu khong: dang ky -> dung het luot -> xoa -> lap lai
-- se reset tran toan he thong). user_id thanh NULL: dem rieng tung nguoi dung `user_id = $1` nen dong
-- NULL chi tinh vao tong toan he thong. Chay lai khong sao (DB tao truoc do con CASCADE + NOT NULL).
ALTER TABLE usage_events ALTER COLUMN user_id DROP NOT NULL;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'usage_events_user_id_fkey' AND confdeltype = 'c') THEN
    ALTER TABLE usage_events DROP CONSTRAINT usage_events_user_id_fkey;
    ALTER TABLE usage_events ADD CONSTRAINT usage_events_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ROW LEVEL SECURITY - moi bang trong schema public deu bat RLS, KHONG tao policy.
-- Anon key (cong khai, lo ra trinh duyet) se bi Supabase Data API tu choi doc bang.
-- API ket noi bang role chu bang (postgres) nen khong bi RLS chan.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE papers        ENABLE ROW LEVEL SECURITY;
ALTER TABLE sections      ENABLE ROW LEVEL SECURITY;
ALTER TABLE chunks        ENABLE ROW LEVEL SECURITY;
ALTER TABLE paper_cards   ENABLE ROW LEVEL SECURITY;
ALTER TABLE users         ENABLE ROW LEVEL SECURITY;
ALTER TABLE threads       ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_events  ENABLE ROW LEVEL SECURITY;

-- Bang checkpoint cua LangGraph (tao boi saver.setup(), co the chua co luc chay file nay).
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['checkpoints', 'checkpoint_writes', 'checkpoint_blobs', 'checkpoint_migrations'] LOOP
    IF to_regclass(t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    END IF;
  END LOOP;
END $$;
