// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useParams: () => ({}), useRouter: () => ({ replace: () => {} }) }));
vi.mock("@/components/account-menu", () => ({ AccountMenu: () => null }));
vi.mock("@/components/papers-context", () => ({
  usePapers: () => ({ papers: [], loading: false, loaded: true, error: null, ingests: [], dismissIngest: () => {}, removePaper: () => Promise.resolve(), refresh: () => Promise.resolve() }),
}));
import { Sidebar } from "@/components/sidebar";

describe("Sidebar", () => {
  it("'Thêm bài báo' goes to the library with the add dialog requested", () => {
    render(<Sidebar />);
    expect(screen.getByRole("link", { name: /Thêm bài báo/ })).toHaveAttribute("href", "/thu-vien?them=1");
  });
});
