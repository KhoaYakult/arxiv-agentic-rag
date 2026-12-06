// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ path: "/thu-vien" }));
const mounts = vi.hoisted(() => ({ me: 0, papers: 0 }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));
vi.mock("@/components/me-context", async () => {
  const React = await import("react");
  return {
    MeProvider: ({ children }: { children: React.ReactNode }) => {
      React.useEffect(() => { mounts.me += 1; }, []);
      return <>{children}</>;
    },
  };
});
vi.mock("@/components/papers-context", async () => {
  const React = await import("react");
  return {
    PapersProvider: ({ children }: { children: React.ReactNode }) => {
      React.useEffect(() => { mounts.papers += 1; }, []);
      return <>{children}</>;
    },
  };
});
vi.mock("@/components/offline-banner", () => ({ OfflineBanner: () => null }));
vi.mock("@/components/sidebar", () => ({ Sidebar: () => <nav aria-label="sidebar-mock" /> }));
import { AppShell } from "@/components/app-shell";

describe("AppShell", () => {
  it("no sidebar on /thu-vien", () => {
    nav.path = "/thu-vien";
    render(<AppShell><p>content</p></AppShell>);
    expect(screen.queryByLabelText("sidebar-mock")).toBeNull();
    expect(screen.getByText("content")).toBeInTheDocument();
  });
  it("sidebar on a paper page", () => {
    nav.path = "/p/arxiv-1706.03762";
    render(<AppShell><p>content</p></AppShell>);
    expect(screen.getByLabelText("sidebar-mock")).toBeInTheDocument();
  });
  it("providers are not remounted when the path goes from /thu-vien to /p/x", () => {
    mounts.me = 0;
    mounts.papers = 0;
    nav.path = "/thu-vien";
    const { rerender } = render(<AppShell><p>content</p></AppShell>);
    nav.path = "/p/x";
    rerender(<AppShell><p>content</p></AppShell>);
    expect(screen.getByLabelText("sidebar-mock")).toBeInTheDocument();
    expect(mounts).toEqual({ me: 1, papers: 1 });
  });
});
