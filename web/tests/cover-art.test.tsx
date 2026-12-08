// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CoverArt } from "@/components/cover-art";
import { PublisherCover } from "@/components/publisher-cover";
import { coverArt } from "@/lib/library";

function bg(id: string) {
  const { container } = render(<CoverArt paperId={id} />);
  return (container.firstElementChild as HTMLElement).style.background;
}

describe("CoverArt", () => {
  it("is decorative (aria-hidden)", () => {
    const { container } = render(<CoverArt paperId="arxiv-1706.03762" />);
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
  });
  it("same paperId -> same background", () => {
    expect(bg("arxiv-1706.03762")).toBe(bg("arxiv-1706.03762"));
    expect(bg("arxiv-1706.03762")).not.toBe("");
  });
  it("different ids usually differ (40 ids -> more than 4 distinct)", () => {
    const set = new Set<string>();
    for (let i = 0; i < 40; i++) set.add(coverArt(`arxiv-2612.${String(i).padStart(5, "0")}`));
    expect(set.size).toBeGreaterThan(4);
  });
});

describe("PublisherCover", () => {
  it("shows title and code and is not a button", () => {
    render(<PublisherCover paperId="arxiv-1706.03762" title="Attention Is All You Need" code="1706.03762" />);
    expect(screen.getByText("Attention Is All You Need")).toBeInTheDocument();
    expect(screen.getByText("1706.03762")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("title wraps anywhere and clamps to 3 lines", () => {
    render(<PublisherCover paperId="x" title="LAB2_MANUAL_Zephyr_Very_Long_Unbroken_Name" code="PDF" />);
    const t = screen.getByText("LAB2_MANUAL_Zephyr_Very_Long_Unbroken_Name");
    expect(t.className).toContain("wrap-anywhere");
    expect(t.className).toContain("line-clamp-3");
  });
});
