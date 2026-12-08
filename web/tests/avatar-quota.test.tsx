// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AvatarQuota } from "@/components/avatar-quota";
import type { Me } from "@/lib/types";

const makeMe = (over: Partial<Me["quota"]> = {}, avatar_url: string | null = null): Me => ({
  email: "a@x.com", name: "An", avatar_url, is_admin: false,
  quota: { asks_left: 9, asks_limit: 10, ingests_left: 1, ingests_limit: 1, resets_at: "2026-12-05T17:00:00Z", ...over },
});

function offsetOf(el: Element) {
  return Number.parseFloat(el.getAttribute("stroke-dashoffset") ?? (el as SVGElement).style.strokeDashoffset);
}

describe("AvatarQuota", () => {
  it("9/10 -> ring offset about 11.3 and dasharray 113.1", () => {
    render(<AvatarQuota me={makeMe()} />);
    const ring = screen.getByTestId("quota-ring");
    expect(offsetOf(ring)).toBeCloseTo(11.31, 1);
    expect(ring.getAttribute("stroke-dasharray")).toBe("113.1");
    expect(ring.getAttribute("style") ?? "").toContain("var(--t-long)");
  });
  it("0/10 -> full offset, 10/10 -> 0", () => {
    const { rerender } = render(<AvatarQuota me={makeMe({ asks_left: 0 })} />);
    expect(offsetOf(screen.getByTestId("quota-ring"))).toBeCloseTo(113.1, 1);
    rerender(<AvatarQuota me={makeMe({ asks_left: 10 })} />);
    expect(offsetOf(screen.getByTestId("quota-ring"))).toBeCloseTo(0, 1);
  });
  it("admin (asks_left null) -> no ring, initial still shown", () => {
    render(<AvatarQuota me={makeMe({ asks_left: null, ingests_left: null })} />);
    expect(screen.queryByTestId("quota-ring")).toBeNull();
    expect(screen.getByText("A")).toBeInTheDocument();
  });
  it("me null -> placeholder, no ring", () => {
    const { container } = render(<AvatarQuota me={null} />);
    expect(screen.queryByTestId("quota-ring")).toBeNull();
    expect(container.querySelector("svg.lucide-user, svg[data-placeholder]")).not.toBeNull();
  });
  it("avatar image is used when present", () => {
    const { container } = render(<AvatarQuota me={makeMe({}, "https://x/y.png")} />);
    expect(container.querySelector("img")).toHaveAttribute("src", "https://x/y.png");
  });
});
