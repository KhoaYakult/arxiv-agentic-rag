// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const summary = vi.hoisted(() => vi.fn());
vi.mock("@/lib/client-api", () => ({ api: { summary } }));
import { SummaryPanel } from "@/components/summary-panel";

const ATT = { paper_id: "arxiv-1706.03762", title: "Attention Is All You Need", authors: "A, B, C, D", num_pages: 15, arxiv_id: "1706.03762", abstract: "The dominant models are RNNs." };

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

beforeEach(() => summary.mockReset());

describe("SummaryPanel", () => {
  it("shows the summary with ask button and arXiv link", async () => {
    summary.mockResolvedValue(ATT);
    render(<SummaryPanel paperId="arxiv-1706.03762" />);
    expect(await screen.findByRole("heading", { name: "Attention Is All You Need" })).toBeInTheDocument();
    expect(screen.getByText("A, B, C và 1 tác giả khác")).toBeInTheDocument();
    expect(screen.getByText("15 trang")).toBeInTheDocument();
    expect(screen.getByText("The dominant models are RNNs.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Hỏi bài này" })).toHaveAttribute("href", "/p/arxiv-1706.03762");
    expect(screen.getByRole("link", { name: "Mở trên arXiv" })).toHaveAttribute("href", "https://arxiv.org/abs/1706.03762");
  });
  it("no abstract, no authors, no arXiv", async () => {
    summary.mockResolvedValue({ ...ATT, paper_id: "up-1", authors: null, num_pages: null, arxiv_id: null, abstract: null });
    render(<SummaryPanel paperId="up-1" />);
    expect(await screen.findByText("Bài này chưa có tóm tắt.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Mở trên arXiv" })).toBeNull();
    expect(screen.getByRole("link", { name: "Hỏi bài này" })).toHaveAttribute("href", "/p/up-1");
  });
  it("error then retry", async () => {
    summary.mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce(ATT);
    render(<SummaryPanel paperId="arxiv-1706.03762" />);
    expect(await screen.findByText("Chưa tải được tóm tắt.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText("The dominant models are RNNs.")).toBeInTheDocument();
  });
  it("ignores a late reply for a previous paper", async () => {
    const a = deferred<typeof ATT>();
    const b = deferred<typeof ATT>();
    summary.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const { rerender } = render(<SummaryPanel paperId="a" />);
    rerender(<SummaryPanel paperId="b" />);
    await act(async () => b.resolve({ ...ATT, paper_id: "b", title: "Paper B" }));
    await act(async () => a.resolve({ ...ATT, paper_id: "a", title: "Paper A" }));
    expect(screen.getByRole("heading", { name: "Paper B" })).toBeInTheDocument();
    expect(screen.queryByText("Paper A")).toBeNull();
  });
  it("live region is a small status line, not the whole panel; panel is aria-busy while loading", async () => {
    const d = deferred<typeof ATT>();
    summary.mockReturnValue(d.promise);
    const { container } = render(<SummaryPanel paperId="arxiv-1706.03762" />);
    const panel = container.querySelector("section")!;
    expect(panel).not.toHaveAttribute("aria-live");
    expect(panel).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("status")).toHaveTextContent("Đang tải tóm tắt");
    await act(async () => { d.resolve(ATT); });
    expect(panel).toHaveAttribute("aria-busy", "false");
    expect(screen.getByRole("status")).toHaveTextContent("Attention Is All You Need");
    expect(screen.getByRole("status")).not.toHaveTextContent("RNNs");
  });
  it("long unbroken titles wrap inside the panel", async () => {
    summary.mockResolvedValue({ ...ATT, paper_id: "up-2", title: "LAB2_MANUAL_Zephyr_BKIT_ARM4_EXTRA_LONG" });
    render(<SummaryPanel paperId="up-2" />);
    expect(await screen.findByRole("heading", { name: "LAB2_MANUAL_Zephyr_BKIT_ARM4_EXTRA_LONG" })).toHaveClass("wrap-anywhere");
  });
});
