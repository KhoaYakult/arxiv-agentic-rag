import { describe, expect, it, vi } from "vitest";

// proxy.ts keo lib/supabase/session (can env + next/server); chi test hang so, nen gia lap.
vi.mock("@/lib/supabase/session", () => ({ refreshSession: vi.fn() }));
const { PUBLIC_PATHS } = await import("@/proxy");

describe("PUBLIC_PATHS", () => {
  it("chi 3 trang cong khai", () => {
    expect([...PUBLIC_PATHS].sort()).toEqual(["/", "/auth/callback", "/quyen-rieng-tu"]);
  });
  it("API va trang trong app khong cong khai", () => {
    for (const p of ["/api/papers", "/thu-vien", "/p/x", "/login"]) expect(PUBLIC_PATHS.has(p)).toBe(false);
  });
});
