// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Paper } from "@/lib/types";

const summary = vi.hoisted(() => vi.fn());
vi.mock("@/lib/client-api", () => ({ api: { summary } }));
vi.mock("@/components/papers-context", () => ({ usePapers: () => ({ removePaper: vi.fn() }) }));
import { PaperIndex } from "@/components/paper-index";
import { __resetSummaryCache } from "@/lib/use-summary";

const P = (id: string, title: string, cat: string | null): Paper => ({
  paper_id: id, title, num_chunks: 1, has_pdf: true, can_delete: false, arxiv_id: cat ? `1.${id}` : null, arxiv_category: cat,
});
const PAPERS = [P("a", "Alpha", "cs.CL"), P("b", "Beta", "cs.CV"), P("c", "Gamma", "cs.CL"), P("d", "Delta", "cs.LG")];

beforeEach(() => {
  __resetSummaryCache();
  summary.mockReset();
  summary.mockImplementation((id: string) =>
    Promise.resolve({ paper_id: id, title: id, authors: null, num_pages: 1, arxiv_id: null, abstract: `abs-${id}` }));
});

const rows = () => screen.getAllByRole("listitem");

describe("PaperIndex", () => {
  it("lists every paper numbered 01.. under Tất cả", () => {
    render(<PaperIndex papers={PAPERS} />);
    expect(rows()).toHaveLength(4);
    expect(within(rows()[3]).getByText("04")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Tất cả/ })).toHaveAttribute("aria-pressed", "true");
  });
  it("filtering to Ngôn ngữ shows only cs.CL rows renumbered from 01", () => {
    render(<PaperIndex papers={PAPERS} />);
    fireEvent.click(screen.getByRole("button", { name: /Ngôn ngữ/ }));
    expect(rows()).toHaveLength(2);
    expect(within(rows()[0]).getByText("01")).toBeInTheDocument();
    expect(within(rows()[0]).getByRole("link", { name: "Alpha" })).toBeInTheDocument();
    expect(within(rows()[1]).getByText("02")).toBeInTheDocument();
    expect(within(rows()[1]).getByRole("link", { name: "Gamma" })).toBeInTheDocument();
  });
  it("several rows can be open at once", async () => {
    render(<PaperIndex papers={PAPERS} />);
    fireEvent.click(within(rows()[0]).getByRole("button", { name: /Tóm tắt/ }));
    fireEvent.click(within(rows()[1]).getByRole("button", { name: /Tóm tắt/ }));
    expect(await screen.findByText("abs-a")).toBeInTheDocument();
    expect(await screen.findByText("abs-b")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Thu gọn/ })).toHaveLength(2);
  });
  it("active tab disappears after the paper is removed -> falls back to Tất cả", () => {
    const { rerender } = render(<PaperIndex papers={PAPERS} />);
    fireEvent.click(screen.getByRole("button", { name: /Học máy/ }));
    expect(rows()).toHaveLength(1);
    rerender(<PaperIndex papers={PAPERS.filter((p) => p.paper_id !== "d")} />);
    expect(screen.getByRole("button", { name: /Tất cả/ })).toHaveAttribute("aria-pressed", "true");
    expect(rows()).toHaveLength(3);
  });
  it("a tab that vanished and later comes back is NOT silently re-selected (state reset to Tất cả)", () => {
    const { rerender } = render(<PaperIndex papers={PAPERS} />);
    fireEvent.click(screen.getByRole("button", { name: /Học máy/ }));
    rerender(<PaperIndex papers={PAPERS.filter((p) => p.paper_id !== "d")} />);
    rerender(<PaperIndex papers={PAPERS} />); // the cs.LG paper is back
    expect(screen.getByRole("button", { name: /Tất cả/ })).toHaveAttribute("aria-pressed", "true");
    expect(rows()).toHaveLength(4);
  });
  it("stagger delay is capped at the 6th row", () => {
    const many = Array.from({ length: 8 }, (_, i) => P(`p${i}`, `T${i}`, "cs.CL"));
    render(<PaperIndex papers={many} />);
    expect(rows()[0].style.animationDelay).toBe("0ms");
    expect(rows()[5].style.animationDelay).toBe("200ms");
    expect(rows()[7].style.animationDelay).toBe("200ms");
  });
});
