// Backend FastAPI GIA cho Playwright: cung hinh dang JSON voi app/api/schemas.py.
// Khong goi mang that, khong ton quota. Chay: node e2e/mock-backend.mjs (cong 8799).
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const PORT = 8799;
const KEY = process.env.APP_API_KEY ?? "test-key";
const pdf = readFileSync(new URL("./fixtures/sample.pdf", import.meta.url));
// Nguoi dung gia: access_token trong cookie phien test chinh la khoa o day (khong phai JWT that).
const USERS = {
  "e2e-alice": { id: "aaaaaaaa-0000-0000-0000-000000000001", email: "alice@example.com", user_metadata: { full_name: "Alice" } },
  "e2e-bob": { id: "bbbbbbbb-0000-0000-0000-000000000002", email: "bob@example.com", user_metadata: { full_name: "Bob" } },
};
const userFrom = (req) => USERS[(req.headers.authorization ?? "").replace(/^Bearer /, "")] ?? null;
const ALICE = USERS["e2e-alice"].id;
const ASK_LIMIT = 10;
// Giong API that: moi thread thuoc 1 (nguoi dung, bai); `current` = thread dang mo cua cap do.
const threads = new Map(); // thread_id -> { userId, paperId, messages: [] }
const current = new Map(); // `${userId}:${paperId}` -> thread_id
function newThread(userId, paperId) {
  const thread_id = randomUUID();
  threads.set(thread_id, { userId, paperId, messages: [] });
  current.set(`${userId}:${paperId}`, thread_id);
  return thread_id;
}
const asked = new Map(); // userId -> so cau da hoi

// Tom tat cua bai Attention: abstract day du (cho /summary) va cau dau (cho abstract_preview trong danh sach).
const ATT_ABSTRACT = "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks.";
const DAY_MS = 24 * 60 * 60 * 1000;

// Them truong the loai / ngay them / tom tat ngan nhu GET /papers that: bai arXiv vua nhap = cs.LG, bai tai len = null.
const papers = new Map([
  ["arxiv-1706.03762", {
    paper_id: "arxiv-1706.03762", title: "Attention Is All You Need", num_chunks: 107, status: "ready", has_pdf: true,
    uploaded_by: ALICE, arxiv_id: "1706.03762", arxiv_category: "cs.CL",
    created_at: new Date(Date.now() - 2 * DAY_MS).toISOString(), abstract_preview: ATT_ABSTRACT.split(". ")[0],
  }],
  ["old-paper", {
    paper_id: "old-paper", title: "Old paper without PDF", num_chunks: 12, status: "ready", has_pdf: false,
    uploaded_by: ALICE, arxiv_id: null, arxiv_category: null, created_at: null, abstract_preview: null,
  }],
]);
const polls = new Map();

const SOURCES = [
  { chunk_id: "c1", section: "6 Results", content_preview: "On the WMT 2014", page_num: 2,
    text: "On the WMT 2014 English-to-French translation task, our big model achieves a BLEU score of 41.0, outperforming all of the previously published single models." },
  { chunk_id: "c2", section: "1 Introduction", content_preview: "Recurrent models", page_num: 1,
    text: "Recurrent models typically factor computation along the symbol positions of the input and output sequences." },
];

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === "/files/sample.pdf") {
    res.writeHead(200, { "Content-Type": "application/pdf", "Access-Control-Allow-Origin": "*" });
    return res.end(pdf);
  }
  // Supabase Auth gia: supabase-js goi GET /auth/v1/user voi Bearer <access_token>.
  if (url.pathname === "/auth/v1/user") {
    const u = userFrom(req);
    return u
      ? send(res, 200, { ...u, aud: "authenticated", role: "authenticated", app_metadata: {}, created_at: "2026-12-01T00:00:00Z" })
      : send(res, 401, { msg: "invalid JWT" });
  }
  if (url.pathname === "/auth/v1/logout") return send(res, 204);
  // Chi cho test: xoa chat + dem cau hoi cua 1 nguoi de moi test bat dau sach (login() trong helpers.ts goi).
  if (req.method === "POST" && url.pathname === "/__reset") {
    const u = USERS[`e2e-${url.searchParams.get("user")}`];
    if (!u) return send(res, 400, { detail: "user?" });
    asked.delete(u.id);
    for (const [id, t] of [...threads]) if (t.userId === u.id) threads.delete(id);
    for (const k of [...current.keys()]) if (k.startsWith(`${u.id}:`)) current.delete(k);
    return send(res, 204);
  }
  if (!url.pathname.startsWith("/api/v1/")) return send(res, 404, { detail: "nf" });
  if (req.headers["x-api-key"] !== KEY) return send(res, 401, { detail: "key" });
  if (req.method === "GET" && url.pathname === "/api/v1/library/showcase") {
    const list = [...papers.values()]
      .filter((p) => p.status === "ready" && p.paper_id.startsWith("arxiv-"))
      .map((p) => ({ arxiv_id: p.paper_id.slice(6), title: p.title }));
    return send(res, 200, { papers: list.slice(0, 8) });
  }
  const me = userFrom(req);
  if (!me) return send(res, 401, { detail: { code: "invalid_token", message: "x" } });
  const path = url.pathname.slice("/api/v1".length);

  if (req.method === "GET" && path === "/me") {
    return send(res, 200, {
      email: me.email, name: me.user_metadata.full_name, avatar_url: null, is_admin: false,
      quota: {
        asks_left: ASK_LIMIT - (asked.get(me.id) ?? 0), asks_limit: ASK_LIMIT,
        ingests_left: 1, ingests_limit: 1, resets_at: "2026-12-05T17:00:00Z",
      },
    });
  }
  if (req.method === "DELETE" && path === "/me") return send(res, 204);

  if (req.method === "GET" && path === "/papers") {
    const ready = [...papers.values()]
      .filter((p) => p.status === "ready")
      .map(({ uploaded_by, ...p }) => ({ ...p, can_delete: uploaded_by === me.id }));
    return send(res, 200, { papers: ready, total: ready.length });
  }
  if (req.method === "POST" && path === "/papers/arxiv") {
    const { arxiv_id } = JSON.parse(await readBody(req));
    const id = `arxiv-${arxiv_id}`;
    papers.set(id, { paper_id: id, title: `Paper ${arxiv_id}`, num_chunks: 0, status: "processing", has_pdf: true, uploaded_by: me.id, arxiv_id, arxiv_category: "cs.LG", created_at: new Date().toISOString(), abstract_preview: null });
    polls.set(id, 0);
    return send(res, 202, { paper_id: id, title: `Paper ${arxiv_id}`, status: "processing", num_chunks: 0, message: "" });
  }
  if (req.method === "POST" && path === "/upload") {
    await readBody(req);
    const id = "uploaded-abc123";
    papers.set(id, { paper_id: id, title: "uploaded.pdf", num_chunks: 0, status: "processing", has_pdf: true, uploaded_by: me.id, arxiv_id: null, arxiv_category: null, created_at: new Date().toISOString(), abstract_preview: null });
    polls.set(id, 0);
    return send(res, 202, { paper_id: id, title: "uploaded.pdf", status: "processing", num_chunks: 0, message: "" });
  }
  let m = path.match(/^\/papers\/([^/]+)\/status$/);
  if (req.method === "GET" && m) {
    const p = papers.get(m[1]);
    if (!p) return send(res, 404, { detail: "nf" });
    if (p.status === "processing") {
      const n = (polls.get(p.paper_id) ?? 0) + 1;
      polls.set(p.paper_id, n);
      if (n >= 2) Object.assign(p, { status: "ready", num_chunks: 42 });
    }
    const { uploaded_by, ...pub } = p;
    return send(res, 200, { ...pub, can_delete: uploaded_by === me.id });
  }
  m = path.match(/^\/papers\/([^/]+)\/summary$/);
  if (req.method === "GET" && m) {
    const p = papers.get(decodeURIComponent(m[1]));
    if (!p || p.status !== "ready") return send(res, 404, { detail: { code: "not_found", message: "nf" } });
    const isAtt = p.paper_id === "arxiv-1706.03762";
    return send(res, 200, {
      paper_id: p.paper_id, title: p.title,
      authors: isAtt ? "Ashish Vaswani, Noam Shazeer, Niki Parmar, Jakob Uszkoreit" : null,
      num_pages: isAtt ? 15 : null, arxiv_id: p.paper_id.startsWith("arxiv-") ? p.paper_id.slice(6) : null,
      abstract: isAtt ? ATT_ABSTRACT : null,
    });
  }
  m = path.match(/^\/papers\/([^/]+)\/conversation$/);
  if (m && req.method === "GET") {
    const id = current.get(`${me.id}:${m[1]}`);
    return send(res, 200, id ? { thread_id: id, messages: threads.get(id).messages } : { thread_id: null, messages: [] });
  }
  if (m && req.method === "POST") {
    return send(res, 200, { thread_id: newThread(me.id, m[1]), messages: [] });
  }
  m = path.match(/^\/papers\/([^/]+)\/pdf-url$/);
  if (req.method === "GET" && m) {
    const p = papers.get(m[1]);
    if (!p || !p.has_pdf) return send(res, 404, { detail: "no pdf" });
    return send(res, 200, { url: `http://127.0.0.1:${PORT}/files/sample.pdf`, expires_in: 3600 });
  }
  m = path.match(/^\/papers\/([^/]+)$/);
  if (req.method === "DELETE" && m) {
    papers.delete(m[1]);
    return send(res, 204);
  }
  if (req.method === "POST" && path === "/ask") {
    const body = JSON.parse(await readBody(req));
    if ((asked.get(me.id) ?? 0) >= ASK_LIMIT) return send(res, 429, { detail: { code: "ask_quota", message: "Het luot hoi hom nay." } });
    if (body.question.includes("lỗi quota")) return send(res, 429, { detail: "quota" });
    if (body.question.includes("đông")) return send(res, 429, { detail: { code: "provider_busy", message: "Dang dong nguoi." } });
    if (body.question.includes("chậm")) await new Promise((r) => setTimeout(r, 4000));
    const answer = body.question.includes("xss")
      ? "Kết quả <script>window.__xss=1</script><img src=x onerror=\"window.__xss=2\"> **an toàn** [1]"
      : "Bản big đạt **41,0 BLEU** trên Anh–Pháp [1], dựa trên kiến trúc không hồi quy [2]. Số ngoài phạm vi [9] bị ẩn.";
    // thread_id la cua server: khong biet / cua nguoi khac / cua bai khac -> 404 (khong lo su ton tai).
    let threadId = body.thread_id;
    if (threadId) {
      const t = threads.get(threadId);
      if (!t || t.userId !== me.id || t.paperId !== body.paper_id) {
        return send(res, 404, { detail: { code: "not_found", message: "Khong tim thay cuoc tro chuyen." } });
      }
    } else {
      threadId = newThread(me.id, body.paper_id);
    }
    asked.set(me.id, (asked.get(me.id) ?? 0) + 1);
    const conv = threads.get(threadId);
    const now = new Date().toISOString();
    const nid = () => conv.messages.length + 1;
    conv.messages.push({ id: nid(), role: "user", content: body.question, sources: [], created_at: now });
    conv.messages.push({ id: nid(), role: "assistant", content: answer, sources: SOURCES, created_at: now });
    return send(res, 200, { answer, thread_id: threadId, grade: "yes", rewrite_count: 1, sources: SOURCES });
  }
  return send(res, 404, { detail: "nf" });
}).listen(PORT, "127.0.0.1", () => console.log(`mock backend on ${PORT}`));
