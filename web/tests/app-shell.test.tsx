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
vi.mock("@/components/ingest-toasts", () => ({ IngestToasts: () => <div data-testid="toasts-mock" /> }));
import { AppShell, useShell } from "@/components/app-shell";

describe("AppShell", () => {
  it("renders the children and no sidebar on /thu-vien", () => {
    nav.path = "/thu-vien";
    render(<AppShell><p>content</p></AppShell>);
    expect(screen.getByText("content")).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).toBeNull();
  });
  it("no sidebar on a paper page either", () => {
    nav.path = "/p/arxiv-1706.03762";
    render(<AppShell><p>content</p></AppShell>);
    expect(screen.getByText("content")).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByLabelText("Mở thanh bên")).toBeNull();
  });
  it("mounts IngestToasts exactly once, on every path", () => {
    for (const path of ["/thu-vien", "/p/x"]) {
      nav.path = path;
      const { unmount } = render(<AppShell><p>content</p></AppShell>);
      expect(screen.getAllByTestId("toasts-mock")).toHaveLength(1);
      unmount();
    }
  });
  it("providers are not remounted when the path goes from /thu-vien to /p/x", () => {
    mounts.me = 0;
    mounts.papers = 0;
    nav.path = "/thu-vien";
    const { rerender } = render(<AppShell><p>content</p></AppShell>);
    nav.path = "/p/x";
    rerender(<AppShell><p>content</p></AppShell>);
    expect(screen.getByText("content")).toBeInTheDocument();
    expect(screen.getAllByTestId("toasts-mock")).toHaveLength(1);
    expect(mounts).toEqual({ me: 1, papers: 1 });
  });
  it("useShell is a no-op stub until the reading screen stops calling it (Task 7)", () => {
    expect(useShell()).toMatchObject({ sidebarCollapsed: false });
    expect(() => useShell().openSidebar()).not.toThrow();
  });
});
