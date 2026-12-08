// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CategoryTabs } from "@/components/category-tabs";

const TABS = [
  { key: "all", label: "Tất cả", count: 7 },
  { key: "cs.CL", label: "Ngôn ngữ", count: 4 },
  { key: "other", label: "Khác", count: 3 },
];

describe("CategoryTabs", () => {
  it("renders labels and counts inside a labelled nav", () => {
    render(<CategoryTabs tabs={TABS} value="all" onChange={() => {}} />);
    expect(screen.getByRole("navigation", { name: "Chủ đề" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Ngôn ngữ/ })).toHaveTextContent("4");
    expect(screen.getByRole("button", { name: /Tất cả/ })).toHaveTextContent("7");
  });
  it("click reports the key", () => {
    const onChange = vi.fn();
    render(<CategoryTabs tabs={TABS} value="all" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Khác/ }));
    expect(onChange).toHaveBeenCalledWith("other");
  });
  it("active tab is aria-pressed and its underline is scaled in", () => {
    const { container } = render(<CategoryTabs tabs={TABS} value="cs.CL" onChange={() => {}} />);
    expect(screen.getByRole("button", { name: /Ngôn ngữ/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Tất cả/ })).toHaveAttribute("aria-pressed", "false");
    const bars = [...container.querySelectorAll<HTMLElement>("button > span[aria-hidden]")];
    expect(bars.map((b) => b.style.transform)).toEqual(["scaleX(0)", "scaleX(1)", "scaleX(0)"]);
  });
});
