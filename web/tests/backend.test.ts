import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// Phien Supabase gia lap: token hop le mac dinh, doi session.token = null de thu 401.
const session = vi.hoisted(() => ({ token: "tok-123" as string | null, signOut: vi.fn(async () => ({ error: null })) }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServer: async () => ({
    auth: {
      getSession: async () => ({ data: { session: session.token ? { access_token: session.token } : null } }),
      signOut: session.signOut,
    },
  }),
}));
const { errorFromStatus, errorFromBackend, proxyJson, backendFetch, requireAccessToken } = await import("@/lib/backend");

beforeEach(() => {
  session.token = "tok-123";
  session.signOut.mockReset();
  session.signOut.mockResolvedValue({ error: null });
});
afterEach(() => vi.unstubAllGlobals());

describe("errorFromStatus", () => {
  it.each([
    [413, "too_large", 413],
    [429, "quota_exhausted", 429],
    [404, "not_found", 404],
    [400, "bad_request", 400],
    [422, "bad_request", 400],
    [403, "server_error", 502],
    [401, "server_error", 502], // API key sai = loi cau hinh server, KHONG phai phien nguoi dung
    [504, "timeout", 504],
    [502, "backend_down", 502], // Vercel/Supabase tam dung -> client coi nhu offline
    [503, "backend_down", 502],
    [500, "server_error", 502],
  ])("%i -> %s", (status, code, out) => expect(errorFromStatus(status)).toEqual({ code, status: out }));
});

describe("errorFromBackend", () => {
  it("dung code tu detail khi API tra code da biet", () => {
    expect(errorFromBackend(429, { detail: { code: "ask_quota" } })).toEqual({ code: "ask_quota", status: 429 });
    expect(errorFromBackend(429, { detail: { code: "provider_busy" } })).toEqual({ code: "provider_busy", status: 429 });
    expect(errorFromBackend(403, { detail: { code: "forbidden" } })).toEqual({ code: "forbidden", status: 403 });
  });
  it("maps backend 403 blocked", () => {
    expect(errorFromBackend(403, { detail: { code: "blocked" } })).toEqual({ code: "blocked", status: 403 });
  });
  it("401 invalid_token -> unauthorized (het phien), 401 khong code -> loi cau hinh", () => {
    expect(errorFromBackend(401, { detail: { code: "invalid_token" } })).toEqual({ code: "unauthorized", status: 401 });
    expect(errorFromBackend(401, { detail: "Thieu header X-API-Key" })).toEqual({ code: "server_error", status: 502 });
  });
  it("code la -> quay ve anh xa theo status nhu cu", () => {
    expect(errorFromBackend(429, { detail: "quota" })).toEqual({ code: "quota_exhausted", status: 429 });
    expect(errorFromBackend(404, null)).toEqual({ code: "not_found", status: 404 });
  });
});

describe("proxyJson", () => {
  it("adds X-API-Key, joins /api/v1 and passes JSON through", async () => {
    process.env.API_BASE = "http://api.test/";
    process.env.APP_API_KEY = "k";
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ papers: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await proxyJson("/papers");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ papers: [] });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api.test/api/v1/papers");
    expect(new Headers(init.headers).get("X-API-Key")).toBe("k");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer tok-123");
  });
  it("giu code cua API trong body loi (vd ask_quota) thay vi quota_exhausted", async () => {
    process.env.API_BASE = "http://api.test";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: { code: "ask_quota", message: "x" } }), { status: 429 })));
    const r = await proxyJson("/ask", { method: "POST" });
    expect(r.status).toBe(429);
    expect((await r.json()).error.code).toBe("ask_quota");
  });
  it("API tra 401 invalid_token -> 401 unauthorized de client dang nhap lai", async () => {
    process.env.API_BASE = "http://api.test";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: { code: "invalid_token", message: "x" } }), { status: 401 })));
    const r = await proxyJson("/papers");
    expect(r.status).toBe(401);
    expect((await r.json()).error.code).toBe("unauthorized");
  });
  it("401 invalid_token: xoa cookie phien Supabase (signOut local) de khong lap vo han roi moi tra 401", async () => {
    process.env.API_BASE = "http://api.test";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: { code: "invalid_token", message: "x" } }), { status: 401 })));
    const r = await proxyJson("/papers");
    expect(session.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(r.status).toBe(401);
    expect((await r.json()).error.code).toBe("unauthorized");
  });
  it("signOut that bai van tra 401 unauthorized, khong nem loi", async () => {
    process.env.API_BASE = "http://api.test";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: { code: "invalid_token", message: "x" } }), { status: 401 })));
    session.signOut.mockRejectedValue(new Error("cookies read-only"));
    const r = await proxyJson("/papers");
    expect(r.status).toBe(401);
    expect((await r.json()).error.code).toBe("unauthorized");
  });
  it("loi khac (401 do APP_API_KEY sai, 429...) KHONG dang xuat nguoi dung", async () => {
    process.env.API_BASE = "http://api.test";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    await proxyJson("/papers");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: { code: "ask_quota", message: "x" } }), { status: 429 })));
    await proxyJson("/ask", { method: "POST" });
    expect(session.signOut).not.toHaveBeenCalled();
  });
  it("409 conflict (paper_id da co nguoi khac them) giu code va thong bao rieng", async () => {
    process.env.API_BASE = "http://api.test";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: { code: "conflict", message: "x" } }), { status: 409 })));
    const r = await proxyJson("/upload", { method: "POST" });
    expect(r.status).toBe(409);
    const e = (await r.json()).error;
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("đã có người khác thêm");
  });
  it("maps backend errors and network failures to the error shape", async () => {
    process.env.API_BASE = "http://api.test/api/v1";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 413 })));
    const r1 = await proxyJson("/upload");
    expect(r1.status).toBe(413);
    expect((await r1.json()).error.code).toBe("too_large");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const r2 = await proxyJson("/papers");
    expect(r2.status).toBe(502);
    expect((await r2.json()).error.code).toBe("backend_down");
  });
  it("maps a 200 with a non-JSON body to server_error", async () => {
    process.env.API_BASE = "http://api.test";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>oops</html>", { status: 200 })));
    const r = await proxyJson("/papers");
    expect(r.status).toBe(502);
    expect((await r.json()).error.code).toBe("server_error");
  });
  it("returns 204 without a body", async () => {
    process.env.API_BASE = "http://api.test";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    expect((await proxyJson("/papers/a", { method: "DELETE" })).status).toBe(204);
  });
  it("returns 401 without calling the backend when there is no Supabase session", async () => {
    process.env.API_BASE = "http://api.test";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    session.token = null;
    const r1 = await proxyJson("/papers");
    expect(r1.status).toBe(401);
    expect((await r1.json()).error.code).toBe("unauthorized");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("requireAccessToken", () => {
  it("tra token khi co phien, tra 401 apiError khi khong", async () => {
    expect(await requireAccessToken()).toBe("tok-123");
    session.token = null;
    const denied = await requireAccessToken();
    expect(typeof denied).not.toBe("string");
    expect((denied as Response).status).toBe(401);
    expect(((await (denied as Response).json()) as { error: { code: string } }).error.code).toBe("unauthorized");
  });
});

describe("backendFetch accessToken", () => {
  it("them Authorization Bearer khi co accessToken, khong co thi bo qua", async () => {
    process.env.API_BASE = "http://api.test";
    const fetchMock = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    await backendFetch("/papers", { accessToken: "abc" });
    await backendFetch("/papers");
    const h = (i: number) => new Headers((fetchMock.mock.calls[i] as unknown as [string, RequestInit])[1].headers);
    expect(h(0).get("Authorization")).toBe("Bearer abc");
    expect(h(1).get("Authorization")).toBeNull();
  });
});

describe("backendFetch signal", () => {
  it("aborts the upstream request when the client signal aborts", async () => {
    process.env.API_BASE = "http://api.test";
    let upstream: AbortSignal | undefined;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      upstream = init.signal ?? undefined;
      return new Response("{}");
    }));
    const client = new AbortController();
    await backendFetch("/ask", { signal: client.signal, timeoutMs: 5000 });
    expect(upstream?.aborted).toBe(false);
    client.abort();
    expect(upstream?.aborted).toBe(true);
  });
});

describe("getShowcase", () => {
  it("returns papers and sends the API key, cached 1 h", async () => {
    process.env.APP_API_KEY = "k";
    process.env.API_BASE = "http://api.test";
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ papers: [{ arxiv_id: "1706.03762", title: "A" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { getShowcase } = await import("@/lib/backend");
    expect(await getShowcase()).toEqual([{ arxiv_id: "1706.03762", title: "A" }]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit & { next?: { revalidate?: number } }];
    expect(url).toBe("http://api.test/api/v1/library/showcase");
    expect(new Headers(init.headers).get("X-API-Key")).toBe("k");
    expect(new Headers(init.headers).get("Authorization")).toBeNull();
    expect(init.next?.revalidate).toBe(3600);
  });
  it.each([
    ["non-OK", async () => new Response("x", { status: 500 })],
    ["throw", async () => { throw new TypeError("network"); }],
    ["bad shape", async () => new Response(JSON.stringify({ nope: 1 }), { status: 200 })],
  ])("%s -> []", async (_n, impl) => {
    vi.stubGlobal("fetch", vi.fn(impl));
    const { getShowcase } = await import("@/lib/backend");
    expect(await getShowcase()).toEqual([]);
  });
});
