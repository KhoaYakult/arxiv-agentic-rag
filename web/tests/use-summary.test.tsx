// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const summary = vi.hoisted(() => vi.fn());
vi.mock("@/lib/client-api", () => ({ api: { summary } }));
import { __resetSummaryCache, useSummary } from "@/lib/use-summary";

const ATT = { paper_id: "a", title: "Attention", authors: "A", num_pages: 15, arxiv_id: "1706.03762", abstract: "RNNs." };

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function Probe({ id, enabled, tag = "p" }: { id: string; enabled: boolean; tag?: string }) {
  const s = useSummary(id, enabled);
  return (
    <div data-testid={tag}>
      <span>{s.state}</span>
      {s.data && <span>{s.data.abstract}</span>}
      <button onClick={s.retry}>retry-{tag}</button>
    </div>
  );
}

beforeEach(() => {
  __resetSummaryCache();
  summary.mockReset();
});

describe("useSummary", () => {
  it("disabled -> idle and no request", () => {
    render(<Probe id="a" enabled={false} />);
    expect(screen.getByText("idle")).toBeInTheDocument();
    expect(summary).not.toHaveBeenCalled();
  });
  it("two components with the same id share one request", async () => {
    const d = deferred<typeof ATT>();
    summary.mockReturnValue(d.promise);
    render(<><Probe id="a" enabled tag="x" /><Probe id="a" enabled tag="y" /></>);
    expect(screen.getAllByText("loading")).toHaveLength(2);
    await act(async () => d.resolve(ATT));
    expect(screen.getAllByText("RNNs.")).toHaveLength(2);
    expect(summary).toHaveBeenCalledTimes(1);
  });
  it("reply after unmount is cached; remount shows it without a second request", async () => {
    const d = deferred<typeof ATT>();
    summary.mockReturnValue(d.promise);
    const first = render(<Probe id="a" enabled />);
    first.unmount();
    await act(async () => d.resolve(ATT));
    render(<Probe id="a" enabled />);
    expect(screen.getByText("ok")).toBeInTheDocument();
    expect(screen.getByText("RNNs.")).toBeInTheDocument();
    expect(summary).toHaveBeenCalledTimes(1);
  });
  it("error is not cached; retry refetches", async () => {
    summary.mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce(ATT);
    render(<Probe id="a" enabled />);
    expect(await screen.findByText("error")).toBeInTheDocument();
    fireEvent.click(screen.getByText("retry-p"));
    expect(await screen.findByText("RNNs.")).toBeInTheDocument();
    expect(summary).toHaveBeenCalledTimes(2);
  });
  it("a later mount after an error asks again", async () => {
    summary.mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce(ATT);
    const first = render(<Probe id="a" enabled />);
    expect(await screen.findByText("error")).toBeInTheDocument();
    first.unmount();
    render(<Probe id="a" enabled />);
    expect(await screen.findByText("RNNs.")).toBeInTheDocument();
    expect(summary).toHaveBeenCalledTimes(2);
  });
  it("keeps data after being disabled again (collapsed row)", async () => {
    summary.mockResolvedValue(ATT);
    const { rerender } = render(<Probe id="a" enabled />);
    expect(await screen.findByText("RNNs.")).toBeInTheDocument();
    rerender(<Probe id="a" enabled={false} />);
    expect(screen.getByText("RNNs.")).toBeInTheDocument();
    rerender(<Probe id="a" enabled />);
    expect(summary).toHaveBeenCalledTimes(1);
  });
  it("re-opening a row after an error shows loading at once (no stale error flash)", async () => {
    const d = deferred<typeof ATT>();
    summary.mockRejectedValueOnce(new Error("x")).mockReturnValueOnce(d.promise);
    const { rerender } = render(<Probe id="a" enabled />);
    expect(await screen.findByText("error")).toBeInTheDocument();
    rerender(<Probe id="a" enabled={false} />);
    rerender(<Probe id="a" enabled />);
    expect(screen.getByText("loading")).toBeInTheDocument();
    expect(screen.queryByText("error")).toBeNull();
    await act(async () => d.resolve(ATT));
    expect(screen.getByText("RNNs.")).toBeInTheDocument();
    expect(summary).toHaveBeenCalledTimes(2);
  });
});
