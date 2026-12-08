// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// GoogleSignIn gia: chi hien gia tri `next` nhan duoc (phai la chuoi, khong phai mang).
vi.mock("@/components/google-sign-in", () => ({
  GoogleSignIn: ({ next, label }: { next?: string; label?: string }) => (
    <div data-testid="gsi" data-type={typeof next} data-label={label ?? ""}>{String(next)}</div>
  ),
}));
vi.mock("@/components/landing/library-showcase", () => ({ LibraryShowcase: () => <div data-testid="showcase" /> }));
vi.mock("@/components/landing/landing-demo", () => ({ LandingDemo: () => <div data-testid="demo" /> }));

import Landing from "@/app/page";

async function renderLanding(sp: { next?: string | string[]; error?: string | string[] }) {
  render(await Landing({ searchParams: Promise.resolve(sp) }));
}

describe("Landing next param", () => {
  it("chuoi duoc chuyen nguyen ven", async () => {
    await renderLanding({ next: "/p/arxiv-1706.03762" });
    for (const el of screen.getAllByTestId("gsi")) expect(el).toHaveTextContent("/p/arxiv-1706.03762");
  });
  it("?next=a&next=b (mang) -> lay gia tri dau, van la chuoi", async () => {
    await renderLanding({ next: ["/p/a", "/p/b"] });
    for (const el of screen.getAllByTestId("gsi")) {
      expect(el.dataset.type).toBe("string");
      expect(el).toHaveTextContent("/p/a");
    }
  });
  it("khong co next -> undefined", async () => {
    await renderLanding({});
    for (const el of screen.getAllByTestId("gsi")) expect(el.dataset.type).toBe("undefined");
  });
  it("error=login (ke ca dang mang) hien thong bao", async () => {
    await renderLanding({ error: ["login", "x"] });
    expect(screen.getByRole("alert")).toHaveTextContent("Đăng nhập chưa thành công");
  });
  it("shows the L1 copy and sections", async () => {
    await renderLanding({});
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Đọc bài báo tiếng Anh.Hỏi bằng tiếng Việt.");
    expect(screen.getByRole("heading", { name: "Cách hoạt động:" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Bạn có thể:" })).toBeInTheDocument();
    expect(screen.getAllByText("Paper Library").length).toBeGreaterThanOrEqual(2); // dau trang + chan trang
    expect(screen.getByRole("link", { name: "Quyền riêng tư" })).toHaveAttribute("href", "/quyen-rieng-tu");
    expect(screen.getAllByTestId("gsi")).toHaveLength(3);
    expect(screen.getByTestId("showcase")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/mượn|phiếu|kệ/i);
  });
  it("only the hero text block carries the page entrance (.rise)", async () => {
    await renderLanding({});
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.parentElement!.className).toContain("rise");
    expect(document.querySelectorAll(".rise")).toHaveLength(1);
  });
});
