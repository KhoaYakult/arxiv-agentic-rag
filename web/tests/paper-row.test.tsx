// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Paper } from "@/lib/types";

const summary = vi.hoisted(() => vi.fn());
const removePaper = vi.hoisted(() => vi.fn());
vi.mock("@/lib/client-api", () => ({ api: { summary } }));
vi.mock("@/components/papers-context", () => ({ usePapers: () => ({ removePaper }) }));
import { PaperRow } from "@/components/paper-row";
import { __resetSummaryCache } from "@/lib/use-summary";

const PAPER: Paper = {
  paper_id: "arxiv-1706.03762", title: "Attention Is All You Need", num_chunks: 10, has_pdf: true, can_delete: true,
  arxiv_id: "1706.03762", arxiv_category: "cs.CL", created_at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
  abstract_preview: "The dominant models are RNNs.",
};
const SUM = { paper_id: PAPER.paper_id, title: PAPER.title, authors: "A, B, C, D", num_pages: 15, arxiv_id: "1706.03762", abstract: "Full abstract text." };

// Giu state open nhu PaperIndex de test nut bam that.
function Harness({ paper = PAPER }: { paper?: Paper }) {
  const [open, setOpen] = useState(false);
  return <ol><PaperRow paper={paper} index={0} open={open} onToggle={() => setOpen((o) => !o)} /></ol>;
}

// getElementById: khi dong, region aria-hidden nen khong tim duoc bang role.
const region = () => document.getElementById("tt-arxiv-1706.03762")!;

beforeEach(() => {
  __resetSummaryCache();
  summary.mockReset();
  removePaper.mockReset();
});

describe("PaperRow", () => {
  it("closed: collapsed region, no fetch, number, title link, teaser, category and age", () => {
    render(<Harness />);
    expect(screen.getByRole("button", { name: /Tóm tắt/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: /Tóm tắt/ })).toHaveAttribute("aria-controls", "tt-arxiv-1706.03762");
    expect(region().style.gridTemplateRows).toBe("0fr");
    expect(summary).not.toHaveBeenCalled();
    expect(screen.getByText("01")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Attention Is All You Need" })).toHaveAttribute("href", "/p/arxiv-1706.03762");
    expect(screen.getByText("The dominant models are RNNs.")).toBeInTheDocument();
    expect(screen.getByText("Ngôn ngữ")).toBeInTheDocument();
    expect(screen.getByText("3 ngày trước")).toBeInTheDocument();
  });
  it("open: expands, label becomes Thu gọn, fetches once and shows the abstract; collapse keeps data", async () => {
    summary.mockResolvedValue(SUM);
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Tóm tắt/ }));
    const toggle = screen.getByRole("button", { name: /Thu gọn/ });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(region().style.gridTemplateRows).toBe("1fr");
    expect(await screen.findByText("Full abstract text.")).toBeInTheDocument();
    expect(screen.getByText(/A, B, C và 1 tác giả khác/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Đọc bài này" })).toHaveAttribute("href", "/p/arxiv-1706.03762");
    expect(screen.getByRole("link", { name: /Mở trên arXiv/ })).toHaveAttribute("href", "https://arxiv.org/abs/1706.03762");
    fireEvent.click(toggle);
    expect(region().style.gridTemplateRows).toBe("0fr");
    expect(screen.getByText("Full abstract text.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Tóm tắt/ }));
    expect(summary).toHaveBeenCalledTimes(1);
  });
  it("uses the longer open timings and shorter close timings", () => {
    summary.mockResolvedValue(SUM);
    render(<Harness />);
    expect(region().style.transitionDuration).toBe("280ms, 160ms");
    fireEvent.click(screen.getByRole("button", { name: /Tóm tắt/ }));
    expect(region().style.transitionDuration).toBe("420ms, 220ms");
  });
  it("no abstract -> plain notice", async () => {
    summary.mockResolvedValue({ ...SUM, abstract: null });
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Tóm tắt/ }));
    expect(await screen.findByText("Bài này chưa có tóm tắt.")).toBeInTheDocument();
  });
  it("error then retry", async () => {
    summary.mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce(SUM);
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Tóm tắt/ }));
    expect(await screen.findByText("Chưa tải được tóm tắt.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText("Full abstract text.")).toBeInTheDocument();
  });
  it("no delete button when can_delete is false; no arXiv link without arxiv_id", async () => {
    summary.mockResolvedValue({ ...SUM, arxiv_id: null });
    render(<Harness paper={{ ...PAPER, can_delete: false, arxiv_id: null, arxiv_category: null }} />);
    fireEvent.click(screen.getByRole("button", { name: /Tóm tắt/ }));
    await screen.findByText("Full abstract text.");
    expect(screen.queryByRole("button", { name: "Xoá bài" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Mở trên arXiv/ })).toBeNull();
    expect(screen.getByText("Tải lên")).toBeInTheDocument();
  });
  it("arXiv paper without a stored category shows Khác", () => {
    render(<Harness paper={{ ...PAPER, arxiv_category: null }} />);
    expect(screen.getByText("Khác")).toBeInTheDocument();
  });
  it("delete: confirm dialog, then removePaper; failure is shown in the dialog", async () => {
    summary.mockResolvedValue(SUM);
    removePaper.mockRejectedValueOnce(new Error("Không xoá được")).mockResolvedValueOnce(undefined);
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /Tóm tắt/ }));
    await screen.findByText("Full abstract text.");
    fireEvent.click(screen.getByRole("button", { name: "Xoá bài" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Attention Is All You Need");
    fireEvent.click(screen.getByRole("button", { name: "Xoá" }));
    expect(await screen.findByText("Không xoá được")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Xoá" }));
    await waitFor(() => expect(removePaper).toHaveBeenCalledTimes(2));
    expect(removePaper).toHaveBeenCalledWith("arxiv-1706.03762");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });
  it("the collapsed region is inert so its links are not reachable by keyboard", () => {
    summary.mockResolvedValue(SUM);
    render(<Harness />);
    expect(region()).toHaveAttribute("inert");
    fireEvent.click(screen.getByRole("button", { name: /Tóm tắt/ }));
    expect(region()).not.toHaveAttribute("inert");
  });
  it("the collapsed region is also aria-hidden (old Safari ignores inert); the teaser hides while open", () => {
    summary.mockResolvedValue(SUM);
    render(<Harness />);
    expect(region()).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("The dominant models are RNNs.")).not.toHaveAttribute("aria-hidden");
    fireEvent.click(screen.getByRole("button", { name: /Tóm tắt/ }));
    expect(region()).not.toHaveAttribute("aria-hidden");
    expect(screen.getByText("The dominant models are RNNs.")).toHaveAttribute("aria-hidden", "true");
  });
});
