import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// Gia lap refreshSession: response co Set-Cookie + Cache-Control nhu thu vien that, userId doi duoc theo test.
const state = vi.hoisted(() => ({ userId: null as string | null, response: null as unknown as NextResponse }));
vi.mock("@/lib/supabase/session", () => ({
  refreshSession: vi.fn(async () => ({ response: state.response, userId: state.userId })),
}));
const { PUBLIC_PATHS, proxy } = await import("@/proxy");

beforeEach(() => {
  state.userId = null;
  state.response = NextResponse.next();
  state.response.cookies.set("sb-x", "v");
  state.response.headers.set("cache-control", "private, no-cache, no-store");
});

const req = (path: string) => new NextRequest(`http://localhost${path}`);
const keepsSession = (r: NextResponse) => {
  expect(r.cookies.get("sb-x")?.value).toBe("v");
  expect(r.headers.get("cache-control")).toBe("private, no-cache, no-store");
};

describe("PUBLIC_PATHS", () => {
  it("chi 3 trang cong khai", () => {
    expect([...PUBLIC_PATHS].sort()).toEqual(["/", "/auth/callback", "/quyen-rieng-tu"]);
  });
  it("API va trang trong app khong cong khai", () => {
    for (const p of ["/api/papers", "/thu-vien", "/p/x", "/login"]) expect(PUBLIC_PATHS.has(p)).toBe(false);
  });
});

describe("proxy()", () => {
  it("chua dang nhap + /api/* -> 401 JSON unauthorized, giu cookie phien", async () => {
    const r = await proxy(req("/api/x"));
    expect(r.status).toBe(401);
    expect((await r.json()).error.code).toBe("unauthorized");
    keepsSession(r);
  });
  it("chua dang nhap + trang trong app -> ve / kem next, giu cookie phien", async () => {
    const r = await proxy(req("/p/x?a=1"));
    expect(r.status).toBe(307);
    const loc = new URL(r.headers.get("location")!);
    expect(loc.pathname).toBe("/");
    expect(loc.search).toBe("?next=%2Fp%2Fx%3Fa%3D1");
    keepsSession(r);
  });
  it("da dang nhap + / -> /thu-vien, giu cookie phien", async () => {
    state.userId = "u1";
    const r = await proxy(req("/"));
    expect(r.status).toBe(307);
    expect(new URL(r.headers.get("location")!).pathname).toBe("/thu-vien");
    keepsSession(r);
  });
  it("chua dang nhap + trang cong khai -> di tiep (tra response cua refreshSession)", async () => {
    for (const p of ["/", "/quyen-rieng-tu", "/auth/callback"]) {
      expect(await proxy(req(p))).toBe(state.response);
    }
  });
  it("da dang nhap + trang trong app -> di tiep", async () => {
    state.userId = "u1";
    expect(await proxy(req("/thu-vien"))).toBe(state.response);
    expect(await proxy(req("/api/papers"))).toBe(state.response);
  });
});
