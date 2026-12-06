// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  useRouter: () => ({ replace: nav.replace }),
}));
vi.mock("@/components/account-menu", () => ({ AccountMenu: () => null }));
vi.mock("@/components/add-paper", () => ({ AddPaper: () => <div data-testid="add" /> }));
vi.mock("@/components/ingest-progress", () => ({ IngestProgress: () => null }));
import { LibraryHeader } from "@/components/library-header";

beforeEach(() => {
  nav.query = "";
  nav.replace.mockClear();
});

describe("LibraryHeader", () => {
  it("without ?them=1 the add dialog is closed and the URL is untouched", () => {
    render(<LibraryHeader />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(nav.replace).not.toHaveBeenCalled();
  });
  it("?them=1 opens the add dialog and strips the param so refresh does not reopen it", async () => {
    nav.query = "them=1";
    render(<LibraryHeader />);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("add")).toBeInTheDocument();
    expect(nav.replace).toHaveBeenCalledWith("/thu-vien");
  });
});
