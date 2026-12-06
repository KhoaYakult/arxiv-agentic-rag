import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// Phien Supabase gia lap (khong co request that o day).
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServer: async () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "tok-123" } } }) } }),
}));

beforeEach(() => {
  process.env.API_BASE = "http://api.test";
  process.env.APP_API_KEY = "k";
});
afterEach(() => vi.unstubAllGlobals());

const UUID = "123e4567-e89b-12d3-a456-426614174000";
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("POST /api/papers/upload", () => {
  it("rejects > 4 MB and non-PDF before calling the backend", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("@/app/api/papers/upload/route");
    const big = new FormData();
    big.append("file", new File(["%PDF" + "x".repeat(4 * 1024 * 1024)], "a.pdf"));
    const r1 = await POST(new Request("http://web/api/papers/upload", { method: "POST", body: big }));
    expect(r1.status).toBe(413);
    const bad = new FormData();
    bad.append("file", new File(["hello"], "a.pdf"));
    const r2 = await POST(new Request("http://web/api/papers/upload", { method: "POST", body: bad }));
    expect(r2.status).toBe(400);
    expect((await r2.json()).error.code).toBe("not_pdf");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("forwards a valid PDF", async () => {
    const fetchMock = vi.fn(async () => ok({ paper_id: "p", title: "P", status: "processing", num_chunks: 0, message: "" }, 202));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("@/app/api/papers/upload/route");
    const fd = new FormData();
    fd.append("file", new File(["%PDF-1.4 x"], "a.pdf"));
    const r = await POST(new Request("http://web/api/papers/upload", { method: "POST", body: fd }));
    expect(r.status).toBe(202);
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe("http://api.test/api/v1/upload");
  });
});

describe("POST /api/papers/upload paper_id", () => {
  it("khong bao gio chuyen tiep paper_id cua client len API", async () => {
    const fetchMock = vi.fn(async () => ok({ paper_id: "p", title: "P", status: "processing", num_chunks: 0, message: "" }, 202));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("@/app/api/papers/upload/route");
    const fd = new FormData();
    fd.append("file", new File(["%PDF-1.4 x"], "a.pdf"));
    fd.append("paper_id", "arxiv-1706-03762");
    const r = await POST(new Request("http://web/api/papers/upload", { method: "POST", body: fd }));
    expect(r.status).toBe(202);
    const sent = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect(sent.has("paper_id")).toBe(false);
    expect(sent.get("file")).toBeInstanceOf(File);
  });
});

describe("POST /api/papers/arxiv", () => {
  it("normalises URLs to ids and rejects junk", async () => {
    const fetchMock = vi.fn(async () => ok({ paper_id: "arxiv-2401.15884", title: "T", status: "processing", num_chunks: 0, message: "" }, 202));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("@/app/api/papers/arxiv/route");
    const r = await POST(new Request("http://web", { method: "POST", body: JSON.stringify({ arxiv_id: "https://arxiv.org/abs/2401.15884" }) }));
    expect(r.status).toBe(202);
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(String(init.body))).toEqual({ arxiv_id: "2401.15884" });
    const bad = await POST(new Request("http://web", { method: "POST", body: JSON.stringify({ arxiv_id: "../x" }) }));
    expect(bad.status).toBe(400);
  });
  it("maps a 413 to the 30 MB arXiv message, not the 4 MB upload one", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ detail: "big" }, 413)));
    const { POST } = await import("@/app/api/papers/arxiv/route");
    const r = await POST(new Request("http://web", { method: "POST", body: JSON.stringify({ arxiv_id: "2401.15884" }) }));
    expect(r.status).toBe(413);
    const e = (await r.json()).error;
    expect(e.code).toBe("arxiv_too_large");
    expect(e.message).toBe("PDF trên arXiv lớn hơn 30 MB, chưa hỗ trợ.");
  });
});

describe("dynamic id routes", () => {
  it("reject traversal ids with 400", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const { GET } = await import("@/app/api/papers/[id]/status/route");
    const r = await GET(new Request("http://web"), { params: Promise.resolve({ id: "a..b" }) });
    expect(r.status).toBe(400);
  });
});

describe("POST /api/ask", () => {
  it("validates question length and forwards", async () => {
    const fetchMock = vi.fn(async () => ok({ answer: "A [1]", thread_id: "t", grade: "yes", rewrite_count: 0, sources: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("@/app/api/ask/route");
    const short = await POST(new Request("http://web", { method: "POST", body: JSON.stringify({ question: "a", paper_id: "p", thread_id: UUID }) }));
    expect(short.status).toBe(400);
    const r = await POST(new Request("http://web", { method: "POST", body: JSON.stringify({ question: "Bài nói gì?", paper_id: "p", thread_id: UUID }) }));
    expect(r.status).toBe(200);
  });
  it("chap nhan body khong co thread_id va tu choi thread_id khong phai UUID", async () => {
    const fetchMock = vi.fn(async () => ok({ answer: "A", thread_id: UUID, grade: "yes", rewrite_count: 0, sources: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("@/app/api/ask/route");
    const none = await POST(new Request("http://web", { method: "POST", body: JSON.stringify({ question: "Bài nói gì?", paper_id: "p" }) }));
    expect(none.status).toBe(200);
    const sent = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(sent).toEqual({ question: "Bài nói gì?", paper_id: "p" });
    const bad = await POST(new Request("http://web", { method: "POST", body: JSON.stringify({ question: "Bài nói gì?", paper_id: "p", thread_id: "web_abc" }) }));
    expect(bad.status).toBe(400);
  });
  it("passes the client abort signal to the backend request", async () => {
    let upstream: AbortSignal | undefined;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      upstream = init.signal ?? undefined;
      return ok({ answer: "A", thread_id: "t", grade: "yes", rewrite_count: 0, sources: [] });
    }));
    const { POST } = await import("@/app/api/ask/route");
    const ctl = new AbortController();
    await POST(new Request("http://web", { method: "POST", body: JSON.stringify({ question: "Bài nói gì?", paper_id: "p", thread_id: UUID }), signal: ctl.signal }));
    expect(upstream?.aborted).toBe(false);
    ctl.abort();
    expect(upstream?.aborted).toBe(true);
  });
});

describe("/api/me", () => {
  it("GET va DELETE chuyen tiep sang /api/v1/me", async () => {
    const fetchMock = vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "DELETE" ? new Response(null, { status: 204 }) : ok({ email: "a@x.com" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { GET, DELETE } = await import("@/app/api/me/route");
    const g = await GET();
    expect(g.status).toBe(200);
    const d = await DELETE();
    expect(d.status).toBe(204);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["http://api.test/api/v1/me", "http://api.test/api/v1/me"]);
  });
});

describe("/api/papers/[id]/conversation", () => {
  it("GET va POST chuyen tiep sang API, id sai -> 400", async () => {
    const fetchMock = vi.fn(async () => ok({ thread_id: null, messages: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const { GET, POST } = await import("@/app/api/papers/[id]/conversation/route");
    const ctx = { params: Promise.resolve({ id: "p1" }) };
    expect((await GET(new Request("http://web"), ctx)).status).toBe(200);
    expect((await POST(new Request("http://web", { method: "POST" }), ctx)).status).toBe(200);
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit?][];
    expect(calls.map((c) => c[0])).toEqual(["http://api.test/api/v1/papers/p1/conversation", "http://api.test/api/v1/papers/p1/conversation"]);
    expect(calls[1][1]?.method).toBe("POST");
    const bad = await GET(new Request("http://web"), { params: Promise.resolve({ id: "a..b" }) });
    expect(bad.status).toBe(400);
  });
});

describe("/api/papers/[id]/summary", () => {
  it("id sai -> 400 invalid_id, id dung -> chuyen tiep sang API", async () => {
    const fetchMock = vi.fn(async () => ok({ paper_id: "arxiv-1706.03762", title: "T", authors: null, num_pages: 15, arxiv_id: "1706.03762", abstract: "a" }));
    vi.stubGlobal("fetch", fetchMock);
    const { GET } = await import("@/app/api/papers/[id]/summary/route");
    const bad = await GET(new Request("http://x"), { params: Promise.resolve({ id: "a/../b" }) });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe("invalid_id");
    expect(fetchMock).not.toHaveBeenCalled();
    const good = await GET(new Request("http://x"), { params: Promise.resolve({ id: "arxiv-1706.03762" }) });
    expect(good.status).toBe(200);
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe("http://api.test/api/v1/papers/arxiv-1706.03762/summary");
  });
});
