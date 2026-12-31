// web/lib/types.ts - hinh dang JSON cua FastAPI (app/api/schemas.py).
export type PaperStatus = "processing" | "ready" | "failed";

export interface Paper {
  paper_id: string;
  title: string;
  num_chunks: number;
  has_pdf: boolean;
  // true khi nguoi dung nay duoc xoa bai (nguoi tai len hoac admin).
  can_delete: boolean;
  // ma arXiv, null = bai tai PDF len
  arxiv_id?: string | null;
  // the loai chinh cua arXiv (vd "cs.CL"); null = chua co / bai tai PDF len
  arxiv_category?: string | null;
  created_at?: string | null;
  abstract_preview?: string | null;
}

export interface PaperSummary {
  paper_id: string;
  title: string;
  authors: string | null;
  num_pages: number | null;
  arxiv_id: string | null;
  abstract: string | null;
}

export interface ShowcasePaper {
  arxiv_id: string;
  title: string;
}

export interface Quota {
  // null = khong gioi han (admin).
  asks_left: number | null;
  asks_limit: number;
  ingests_left: number | null;
  ingests_limit: number;
  resets_at: string;
}

export interface Me {
  email: string;
  name: string | null;
  avatar_url: string | null;
  is_admin: boolean;
  quota: Quota;
  // server co bat tinh nang gan khoa rieng khong
  own_keys_enabled?: boolean;
  // khoa Groq dang gan (chi 4 ky tu cuoi); null = chua gan. Co khoa thi quota.asks_left = null
  groq_key?: { last4: string } | null;
}

export interface Source {
  chunk_id: string;
  section: string;
  content_preview: string;
  text: string;
  page_num: number | null;
}

export interface ServerMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  sources: Source[];
  created_at: string;
}

export interface Conversation {
  // null = chua co cuoc tro chuyen nao; /ask lan dau se tao.
  thread_id: string | null;
  messages: ServerMessage[];
}

export interface AskResult {
  answer: string;
  thread_id: string;
  grade: "yes" | "no";
  rewrite_count: number;
  sources: Source[];
}

export interface StatusResult {
  paper_id: string;
  title: string;
  status: PaperStatus;
  num_chunks: number;
  has_pdf: boolean;
  // so doan da lap chi muc; chi co khi dang xu ly (num_chunks = tong, 0 = con dang doc PDF)
  chunks_done?: number | null;
}

export interface UploadResult {
  paper_id: string;
  title: string;
  status: PaperStatus;
  num_chunks: number;
  message: string;
}
