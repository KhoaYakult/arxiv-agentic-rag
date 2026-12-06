// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Paper } from "@/lib/types";

const state = vi.hoisted(() => ({
  value: { papers: [] as unknown[], loaded: true, error: null as string | null, ingests: [] as unknown[], refresh: () => Promise.resolve() },
}));
vi.mock("@/components/papers-context", () => ({ usePapers: () => state.value }));
vi.mock("@/components/me-context", () => ({ useMe: () => ({ me: null, refresh: () => Promise.resolve() }) }));
vi.mock("@/components/summary-panel", () => ({ SummaryPanel: ({ paperId }: { paperId: string }) => <div data-testid="panel">{paperId}</div> }));
vi.mock("@/components/library-header", () => ({ LibraryHeader: () => <header>header-stub</header> }));
vi.mock("@/components/add-paper", () => ({ AddPaper: () => <div data-testid="add" /> }));
vi.mock("@/components/ingest-progress", () => ({ IngestProgress: () => null }));
import LibraryPage from "@/app/(app)/thu-vien/page";

const P = (id: string, title: string): Paper =>
  ({ paper_id: id, title, num_chunks: 1, has_pdf: true, can_delete: false, arxiv_id: null });

function setPapers(papers: Paper[], extra: Partial<typeof state.value> = {}) {
  state.value = { ...state.value, papers, loaded: true, error: null, ...extra };
}

beforeEach(() => setPapers([]));

describe("/thu-vien", () => {
  it("first paper selected by default, clicking another cover switches the panel", () => {
    setPapers([P("one", "First Paper"), P("two", "Second Paper")]);
    render(<LibraryPage />);
    expect(screen.getByTestId("panel")).toHaveTextContent("one");
    fireEvent.click(screen.getByRole("button", { name: /Second Paper/ }));
    expect(screen.getByTestId("panel")).toHaveTextContent("two");
  });
  it("selected paper disappears -> falls back to the first remaining", () => {
    setPapers([P("one", "First Paper"), P("two", "Second Paper")]);
    const { rerender } = render(<LibraryPage />);
    fireEvent.click(screen.getByRole("button", { name: /Second Paper/ }));
    expect(screen.getByTestId("panel")).toHaveTextContent("two");
    setPapers([P("one", "First Paper")]);
    rerender(<LibraryPage />);
    expect(screen.getByTestId("panel")).toHaveTextContent("one");
  });
  it("empty library -> onboarding heading and AddPaper, no shelf", () => {
    render(<LibraryPage />);
    expect(screen.getByRole("heading", { name: "Thêm một bài báo để bắt đầu" })).toBeInTheDocument();
    expect(screen.getByTestId("add")).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByTestId("panel")).toBeNull();
  });
  it("load error -> no onboarding heading, error shown instead (#35)", () => {
    setPapers([], { error: "boom" });
    render(<LibraryPage />);
    expect(screen.queryByText("Thêm một bài báo để bắt đầu")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("boom");
  });
  it("no library jargon in visible text", () => {
    setPapers([P("one", "First Paper"), P("two", "Second Paper")]);
    const { container } = render(<LibraryPage />);
    expect(container.textContent ?? "").not.toMatch(/mượn|phiếu|kệ/i);
  });
});
