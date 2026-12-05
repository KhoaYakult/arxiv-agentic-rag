-- Phase 2.6 (2026-12-04): tai khoan Google, chat rieng, quota.
-- Chay 1 lan tren Supabase SQL Editor TRUOC KHI deploy API moi. Chay lai khong sao (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS users (
    id           UUID PRIMARY KEY,                 -- = sub trong JWT Supabase
    email        TEXT NOT NULL,
    name         TEXT,
    avatar_url   TEXT,
    blocked      BOOLEAN NOT NULL DEFAULT false,   -- khoa tai khoan: UPDATE users SET blocked = true WHERE email = '...'
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE papers ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL;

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

-- Anon key gio lo ra trinh duyet: bat RLS (khong policy) de Supabase Data API khong doc duoc bang nao.
-- API ket noi bang role chu bang (postgres) nen khong bi RLS chan.
ALTER TABLE papers        ENABLE ROW LEVEL SECURITY;
ALTER TABLE sections      ENABLE ROW LEVEL SECURITY;
ALTER TABLE chunks        ENABLE ROW LEVEL SECURITY;
ALTER TABLE paper_cards   ENABLE ROW LEVEL SECURITY;
ALTER TABLE users         ENABLE ROW LEVEL SECURITY;
ALTER TABLE threads       ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_events  ENABLE ROW LEVEL SECURITY;

-- Bang checkpoint cua LangGraph (tao boi saver.setup(), co the chua co).
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['checkpoints', 'checkpoint_writes', 'checkpoint_blobs', 'checkpoint_migrations'] LOOP
    IF to_regclass(t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    END IF;
  END LOOP;
END $$;
