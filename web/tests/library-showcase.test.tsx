// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const showcase = vi.hoisted(() => ({ papers: [] as { arxiv_id: string; title: string }[] }));
vi.mock("@/lib/backend", () => ({ getShowcase: async () => showcase.papers }));
import { LibraryShowcase } from "@/components/landing/library-showcase";

describe("LibraryShowcase", () => {
  it("renders nothing when empty", async () => {
    showcase.papers = [];
    const { container } = render(await LibraryShowcase());
    expect(container).toBeEmptyDOMElement();
  });
  it("renders covers with code, not clickable", async () => {
    showcase.papers = [{ arxiv_id: "1706.03762", title: "Attention Is All You Need" }];
    render(await LibraryShowcase());
    expect(screen.getByRole("heading", { name: "Đang có trong thư viện" })).toBeInTheDocument();
    expect(screen.getByText("Attention Is All You Need")).toBeInTheDocument();
    expect(screen.getByText("1706.03762")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("scroll row is keyboard focusable and labelled by the heading", async () => {
    showcase.papers = [{ arxiv_id: "1706.03762", title: "Attention Is All You Need" }];
    render(await LibraryShowcase());
    const row = screen.getAllByRole("region", { name: "Đang có trong thư viện" }).find((el) => el.hasAttribute("tabindex"))!;
    expect(row).toBeDefined();
    expect(row).toHaveAttribute("tabindex", "0");
    expect(row).toHaveAttribute("aria-labelledby", "showcase");
  });
  it("no wooden plank, covers sit in a horizontal scroll row", async () => {
    showcase.papers = [{ arxiv_id: "1706.03762", title: "Attention Is All You Need" }];
    const { container } = render(await LibraryShowcase());
    expect(container.querySelector(".bg-plank")).toBeNull();
    const row = screen.getAllByRole("region", { name: "Đang có trong thư viện" }).find((el) => el.hasAttribute("tabindex"))!;
    expect(row.className).toContain("overflow-x-auto");
  });
});
