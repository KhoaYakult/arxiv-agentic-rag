// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LayoutSwitch } from "@/components/layout-switch";

describe("LayoutSwitch", () => {
  it("reserve: giu cho (cung kich thuoc), an, inert, khong focus duoc, khong phai radiogroup", () => {
    render(<LayoutSwitch value="both" onChange={() => {}} hasPdf={false} narrow={false} reserve />);
    const ph = screen.getByTestId("layout-switch-placeholder");
    expect(ph).toHaveAttribute("aria-hidden", "true");
    expect(ph).toHaveAttribute("inert");
    expect(ph.className).toContain("invisible");
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(ph.querySelectorAll("button").length).toBe(3);
    ph.querySelectorAll("button").forEach((b) => expect(b).toHaveAttribute("tabindex", "-1"));
  });

  it("khong co PDF: khong render gi", () => {
    const { container } = render(<LayoutSwitch value="chat" onChange={() => {}} hasPdf={false} narrow={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("man rong: 3 lua chon trong radiogroup co ten Bo cuc", () => {
    render(<LayoutSwitch value="both" onChange={() => {}} hasPdf narrow={false} />);
    expect(screen.getByRole("radiogroup", { name: "Bố cục" })).toBeInTheDocument();
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Chat", "Cả hai", "PDF"]);
  });

  it("man hep: chi Chat va PDF", () => {
    render(<LayoutSwitch value="chat" onChange={() => {}} hasPdf narrow />);
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Chat", "PDF"]);
  });

  it("bam PDF goi onChange('pdf'); aria-checked theo value", () => {
    const onChange = vi.fn();
    const { rerender } = render(<LayoutSwitch value="both" onChange={onChange} hasPdf narrow={false} />);
    expect(screen.getByRole("radio", { name: "Cả hai" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "PDF" })).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByRole("radio", { name: "PDF" }));
    expect(onChange).toHaveBeenCalledWith("pdf");
    rerender(<LayoutSwitch value="pdf" onChange={onChange} hasPdf narrow={false} />);
    expect(screen.getByRole("radio", { name: "PDF" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Cả hai" })).toHaveAttribute("aria-checked", "false");
  });

  it("mui ten phai/trai doi lua chon (radiogroup)", () => {
    const onChange = vi.fn();
    render(<LayoutSwitch value="both" onChange={onChange} hasPdf narrow={false} />);
    fireEvent.keyDown(screen.getByRole("radio", { name: "Cả hai" }), { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("pdf");
    fireEvent.keyDown(screen.getByRole("radio", { name: "Cả hai" }), { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("chat");
  });

  it("chi lua chon dang chon nam trong thu tu Tab", () => {
    render(<LayoutSwitch value="both" onChange={() => {}} hasPdf narrow={false} />);
    expect(screen.getByRole("radio", { name: "Cả hai" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("radio", { name: "Chat" })).toHaveAttribute("tabindex", "-1");
  });

  it("nut du lon tren mobile (>= 44 px)", () => {
    render(<LayoutSwitch value="both" onChange={() => {}} hasPdf narrow={false} />);
    expect(screen.getByRole("radio", { name: "Chat" }).className).toContain("min-h-11");
  });
});
