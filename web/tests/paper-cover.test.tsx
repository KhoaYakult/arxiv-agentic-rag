// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PaperCover } from "@/components/paper-cover";

describe("PaperCover", () => {
  it("as div is not a button", () => {
    render(<PaperCover as="div" title="Attention Is All You Need" code="1706.03762" year={2017} color="#1f4a3a" />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Attention Is All You Need")).toBeInTheDocument();
    expect(screen.getByText("2017")).toBeInTheDocument();
  });
  it("as button reports pressed state and clicks", () => {
    const onClick = vi.fn();
    render(<PaperCover as="button" title="T" code="PDF" color="#6e2a26" selected onClick={onClick} />);
    const b = screen.getByRole("button", { name: /T/ });
    expect(b).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledOnce();
  });
  it("sm size clamps the title to 4 lines, md to 6 (no mid-line clipping)", () => {
    const { rerender } = render(<PaperCover as="div" title="Long title" code="PDF" color="#1f4a3a" size="sm" />);
    expect(screen.getByText("Long title")).toHaveClass("line-clamp-4");
    expect(screen.getByText("Long title")).not.toHaveClass("line-clamp-6");
    rerender(<PaperCover as="div" title="Long title" code="PDF" color="#1f4a3a" />);
    expect(screen.getByText("Long title")).toHaveClass("line-clamp-6");
  });
  it("long unbroken file-name titles wrap inside the cover", () => {
    render(<PaperCover as="div" title="LAB2_MANUAL_Zephyr_BKIT_ARM4_EXTRA_LONG" code="PDF" color="#4f5a2a" />);
    expect(screen.getByText("LAB2_MANUAL_Zephyr_BKIT_ARM4_EXTRA_LONG")).toHaveClass("wrap-anywhere");
  });
});
