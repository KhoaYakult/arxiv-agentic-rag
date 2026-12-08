// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Paper } from "@/lib/types";

const state = vi.hoisted(() => ({
  value: { papers: [] as unknown[], loaded: true, error: null as string | null, ingests: [] as unknown[], refresh: () => Promise.resolve() },
}));
vi.mock("@/components/papers-context", () => ({ usePapers: () => state.value }));
vi.mock("@/components/me-context", () => ({ useMe: () => ({ me: null, refresh: () => Promise.resolve() }) }));
vi.mock("@/components/paper-index", () => ({
  PaperIndex: ({ papers }: { papers: { paper_id: string }[] }) => <ol data-testid="index">{papers.map((p) => <li key={p.paper_id}>{p.paper_id}</li>)}</ol>,
}));
vi.mock("@/components/library-header", () => ({ LibraryHeader: () => <header>header-stub</header> }));
vi.mock("@/components/add-paper", () => ({ AddPaper: () => <div data-testid="add" /> }));
vi.mock("@/components/ingest-progress", () => ({ IngestProgress: () => <div data-testid="progress" /> }));
import LibraryPage from "@/app/(app)/thu-vien/page";

const P = (id: string, title: string): Paper =>
  ({ paper_id: id, title, num_chunks: 1, has_pdf: true, can_delete: false, arxiv_id: null });

function setPapers(papers: Paper[], extra: Partial<typeof state.value> = {}) {
  state.value = { ...state.value, papers, loaded: true, error: null, ...extra };
}

beforeEach(() => setPapers([]));

describe("/thu-vien", () => {
  it("shows the heading, the count line and the index for a non-empty library", () => {
    setPapers([P("one", "First Paper"), P("two", "Second Paper")]);
    render(<LibraryPage />);
    expect(screen.getByRole("heading", { name: "Thư viện" })).toBeInTheDocument();
    expect(screen.getByText("2 bài. Bấm “Tóm tắt” để xem nhanh, bấm tên bài để đọc.")).toBeInTheDocument();
    expect(screen.getByTestId("index")).toHaveTextContent("onetwo");
  });
  it("empty library -> onboarding heading and AddPaper, no index", () => {
    render(<LibraryPage />);
    expect(screen.getByRole("heading", { name: "Thêm một bài báo để bắt đầu" })).toBeInTheDocument();
    expect(screen.getByTestId("add")).toBeInTheDocument();
    expect(screen.queryByTestId("index")).toBeNull();
  });
  it("empty library -> ingest progress sits under AddPaper (first upload needs feedback)", () => {
    render(<LibraryPage />);
    const add = screen.getByTestId("add");
    expect(add.compareDocumentPosition(screen.getByTestId("progress")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("non-empty library -> ingest progress still on the page (a closed dialog must not hide failures)", () => {
    setPapers([P("one", "First Paper")]);
    render(<LibraryPage />);
    expect(screen.getByTestId("progress")).toBeInTheDocument();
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
