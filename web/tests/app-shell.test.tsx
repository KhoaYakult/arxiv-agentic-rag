// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ path: "/thu-vien" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));
vi.mock("@/components/me-context", () => ({ MeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/papers-context", () => ({ PapersProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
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
});
