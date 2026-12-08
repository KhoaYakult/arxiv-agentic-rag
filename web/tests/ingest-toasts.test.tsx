// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IngestJob } from "@/components/papers-context";

const state = vi.hoisted(() => ({ ingests: [] as unknown[], pathname: "/thu-vien" }));
const dismissIngest = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => state.pathname }));
vi.mock("@/components/papers-context", () => ({
  usePapers: () => ({ ingests: state.ingests, dismissIngest }),
}));

import { IngestToasts } from "@/components/ingest-toasts";

const job = (over: Partial<IngestJob> = {}): IngestJob => ({
  key: "k1", paperId: "x", title: "Paper X", status: "ready", startedAt: 1, notify: true, ...over,
});

beforeEach(() => {
  vi.useFakeTimers();
  dismissIngest.mockReset();
  state.pathname = "/thu-vien";
  state.ingests = [];
});
afterEach(() => vi.useRealTimers());

describe("IngestToasts", () => {
  it("ready + notify -> title, 'Đã sẵn sàng' and link 'Mở bài' to /p/x", () => {
    state.ingests = [job()];
    render(<IngestToasts />);
    expect(screen.getByText("Paper X")).toBeInTheDocument();
    expect(screen.getByText("Đã sẵn sàng")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mở bài" })).toHaveAttribute("href", "/p/x");
  });
  it("clicking 'Mở bài' also dismisses that toast", () => {
    state.ingests = [job()];
    render(<IngestToasts />);
    fireEvent.click(screen.getByRole("link", { name: "Mở bài" }));
    expect(dismissIngest).toHaveBeenCalledWith("k1");
  });
  it("live region exists even when empty", () => {
    const { container } = render(<IngestToasts />);
    expect(container.querySelector("[aria-live='polite']")).not.toBeNull();
  });
  it("job without notify is not shown", () => {
    state.ingests = [job({ notify: false })];
    render(<IngestToasts />);
    expect(screen.queryByText("Paper X")).toBeNull();
  });
  it("job whose paper is the one currently open is not shown", () => {
    state.pathname = "/p/x";
    state.ingests = [job()];
    render(<IngestToasts />);
    expect(screen.queryByText("Paper X")).toBeNull();
  });
  it("failed job shows its error text and no 'Mở bài'", () => {
    state.ingests = [job({ status: "failed", paperId: null, error: "Xử lý thất bại." })];
    render(<IngestToasts />);
    expect(screen.getByText("Xử lý thất bại.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Mở bài" })).toBeNull();
  });
  it("close button (aria-label Đóng) calls dismissIngest", () => {
    state.ingests = [job()];
    render(<IngestToasts />);
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    expect(dismissIngest).toHaveBeenCalledWith("k1");
  });
  it("ready toast auto-dismisses after 6000 ms, not before", () => {
    state.ingests = [job()];
    render(<IngestToasts />);
    act(() => { vi.advanceTimersByTime(5900); });
    expect(dismissIngest).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(100); });
    expect(dismissIngest).toHaveBeenCalledWith("k1");
  });
  it("failed toast never auto-dismisses", () => {
    state.ingests = [job({ status: "failed", error: "Lỗi" })];
    render(<IngestToasts />);
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(dismissIngest).not.toHaveBeenCalled();
  });
  it("5 notify jobs -> 3 toasts, newest first", () => {
    state.ingests = [1, 2, 3, 4, 5].map((n) => job({ key: `k${n}`, paperId: `p${n}`, title: `Paper ${n}`, startedAt: n }));
    render(<IngestToasts />);
    const links = screen.getAllByRole("link", { name: "Mở bài" });
    expect(links).toHaveLength(3);
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/p/p5", "/p/p4", "/p/p3"]);
  });
  it("a dismissed toast stays 150 ms for its exit animation, then goes", () => {
    state.ingests = [job()];
    const { rerender } = render(<IngestToasts />);
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    state.ingests = []; // dismissIngest that da bo job khoi danh sach
    rerender(<IngestToasts />);
    expect(screen.getByText("Paper X").closest("[data-state]")).toHaveAttribute("data-state", "leaving");
    act(() => { vi.advanceTimersByTime(150); });
    expect(screen.queryByText("Paper X")).toBeNull();
  });
});
