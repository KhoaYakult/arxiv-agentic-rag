// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Paper } from "@/lib/types";

// Dung IngestProgress that (khong mock): kiem tra bao loi them bai hien tren trang thu vien KHONG trong.
const state = vi.hoisted(() => ({
  value: {
    papers: [] as unknown[], loaded: true, error: null as string | null, refresh: () => Promise.resolve(),
    dismissIngest: () => {},
    ingests: [] as unknown[],
  },
}));
vi.mock("@/components/papers-context", () => ({ usePapers: () => state.value }));
vi.mock("@/components/me-context", () => ({ useMe: () => ({ me: null, refresh: () => Promise.resolve() }) }));
vi.mock("@/components/paper-index", () => ({ PaperIndex: () => <ol data-testid="index" /> }));
vi.mock("@/components/library-header", () => ({ LibraryHeader: () => <header>header-stub</header> }));
vi.mock("@/components/add-paper", () => ({ AddPaper: () => <div data-testid="add" /> }));
import LibraryPage from "@/app/(app)/thu-vien/page";

const P = (id: string): Paper => ({ paper_id: id, title: id, num_chunks: 1, has_pdf: true, can_delete: false, arxiv_id: null });

describe("/thu-vien: tien trinh them bai khi thu vien da co bai", () => {
  it("them bai that bai (dialog da dong) -> thong bao loi van hien tren trang", () => {
    state.value = {
      ...state.value,
      papers: [P("one")],
      ingests: [{ key: "k1", paperId: null, title: "arXiv 2401.00001", status: "failed", startedAt: 1, error: "Hết lượt thêm bài hôm nay." }],
    };
    render(<LibraryPage />);
    expect(screen.getByTestId("index")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Hết lượt thêm bài hôm nay.");
    expect(screen.getByRole("region", { name: "Tiến trình thêm bài" })).toBeInTheDocument();
  });
});
