// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Shelf } from "@/components/shelf";
import type { Paper } from "@/lib/types";

const P = (id: string, title: string, arxiv_id: string | null = null): Paper =>
  ({ paper_id: id, title, num_chunks: 1, has_pdf: true, can_delete: false, arxiv_id });

describe("Shelf", () => {
  it("one paper -> one tier, selected", () => {
    render(<Shelf papers={[P("arxiv-1706.03762", "Attention", "1706.03762")]} selectedId="arxiv-1706.03762" onSelect={() => {}} />);
    expect(screen.getAllByRole("list")).toHaveLength(1);
    const b = screen.getByRole("button", { name: /Attention/ });
    expect(b).toHaveAttribute("aria-pressed", "true");
    expect(within(b).getByText("1706.03762")).toBeInTheDocument();
    expect(within(b).getByText("2017")).toBeInTheDocument();
  });
  it("five papers -> two tiers (3 + 2), PDF label for uploads, click selects", () => {
    const onSelect = vi.fn();
    const papers = [P("a", "A"), P("b", "B"), P("c", "C"), P("d", "D"), P("e", "E")];
    render(<Shelf papers={papers} selectedId="a" onSelect={onSelect} />);
    const tiers = screen.getAllByRole("list");
    expect(tiers).toHaveLength(2);
    expect(within(tiers[0]).getAllByRole("button")).toHaveLength(3);
    expect(within(tiers[1]).getAllByRole("button")).toHaveLength(2);
    expect(screen.getAllByText("PDF")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: /D$/ }));
    expect(onSelect).toHaveBeenCalledWith("d");
  });
});
