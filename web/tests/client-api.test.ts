import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/client-api";

afterEach(() => vi.unstubAllGlobals());

describe("client-api abort", () => {
  it("rethrows AbortError when Stop is pressed while the body is being read", async () => {
    const controller = new AbortController();
    const res = {
      status: 200,
      ok: true,
      json: async () => {
        controller.abort(); // bam Dung giua luc doc body
        return null;
      },
    };
    vi.stubGlobal("fetch", vi.fn(async () => res));
    await expect(api.ask({ question: "abc", paper_id: "p", thread_id: "t" }, controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});

describe("client-api me", () => {
  it("me() goi GET /api/me; deleteMe() goi DELETE va chap nhan 204", async () => {
    const me = { email: "a@x.com", name: null, avatar_url: null, is_admin: false,
      quota: { asks_left: 1, asks_limit: 10, ingests_left: 1, ingests_limit: 1, resets_at: "2026-12-05T17:00:00Z" } };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ status: 200, ok: true, json: async () => me })
      .mockResolvedValueOnce({ status: 204, ok: true, json: async () => null });
    vi.stubGlobal("fetch", fetchMock);
    await expect(api.me()).resolves.toEqual(me);
    await expect(api.deleteMe()).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/me");
    expect(fetchMock.mock.calls[1]).toEqual(["/api/me", { method: "DELETE" }]);
  });
});
