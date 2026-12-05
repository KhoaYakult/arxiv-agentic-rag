// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const me = vi.fn().mockResolvedValue({
  email: "a@x.com", name: "A", avatar_url: null, is_admin: false,
  quota: { asks_left: 3, asks_limit: 10, ingests_left: 1, ingests_limit: 1, resets_at: "2026-12-05T17:00:00Z" },
});
vi.mock("@/lib/client-api", () => ({ api: { me: (...a: unknown[]) => me(...a) } }));

import { MeProvider, useMe } from "@/components/me-context";

function Show() {
  const { me } = useMe();
  return <span>{me ? `${me.email} ${me.quota.asks_left}` : "loading"}</span>;
}

describe("MeProvider", () => {
  it("tai /api/me mot lan va cung cap cho con", async () => {
    render(<MeProvider><Show /></MeProvider>);
    await waitFor(() => expect(screen.getByText("a@x.com 3")).toBeInTheDocument());
    expect(me).toHaveBeenCalledTimes(1);
  });
});
