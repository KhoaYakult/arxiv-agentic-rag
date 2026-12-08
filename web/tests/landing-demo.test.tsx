// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LandingDemo } from "@/components/landing/landing-demo";

describe("LandingDemo", () => {
  it("starts highlighted and toggles with the page chip", () => {
    render(<LandingDemo />);
    const chip = screen.getByRole("button", { name: "tr. 8" });
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("demo-highlight")).toHaveAttribute("data-on", "true");
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("demo-highlight")).toHaveAttribute("data-on", "false");
    expect(screen.getByText('Bấm chip "tr. 8" để mở đúng đoạn')).toBeInTheDocument();
  });

  it("page label is dark enough on cream (>= 4.5:1)", () => {
    render(<LandingDemo />);
    expect(screen.getByText("Trang 8").className).toContain("text-[#6b6150]");
  });
});
