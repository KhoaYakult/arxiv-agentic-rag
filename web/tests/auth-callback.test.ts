import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const exchange = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServer: async () => ({ auth: { exchangeCodeForSession: exchange } }),
}));
const { GET } = await import("@/app/auth/callback/route");

beforeEach(() => {
  exchange.mockReset();
  exchange.mockResolvedValue({ error: null });
});

const call = (qs: string) => GET(new Request(`http://web.test/auth/callback${qs}`));
const where = (r: Response) => {
  const u = new URL(r.headers.get("location")!);
  return u.origin + u.pathname + u.search;
};

describe("GET /auth/callback", () => {
  it("ma tot + next noi bo -> ve next", async () => {
    expect(where(await call("?code=c&next=/p/x"))).toBe("http://web.test/p/x");
    expect(exchange).toHaveBeenCalledWith("c");
  });
  it("next ngoai (//evil.com) -> /thu-vien cung origin", async () => {
    expect(where(await call("?code=c&next=//evil.com"))).toBe("http://web.test/thu-vien");
  });
  it("khong co next -> /thu-vien", async () => {
    expect(where(await call("?code=c"))).toBe("http://web.test/thu-vien");
  });
  it("doi ma loi -> /?error=login", async () => {
    exchange.mockResolvedValue({ error: { message: "bad" } });
    expect(where(await call("?code=c&next=/p/x"))).toBe("http://web.test/?error=login");
  });
  it("thieu ma -> /?error=login, khong goi Supabase", async () => {
    expect(where(await call("?next=/p/x"))).toBe("http://web.test/?error=login");
    expect(exchange).not.toHaveBeenCalled();
  });
});
