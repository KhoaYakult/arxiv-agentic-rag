-- Chu de chinh arXiv (vd 'cs.CL') de loc danh sach. Chay tren Supabase TRUOC khi deploy API moi.
ALTER TABLE papers ADD COLUMN IF NOT EXISTS arxiv_category TEXT;
