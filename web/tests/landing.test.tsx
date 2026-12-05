// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// GoogleSignIn gia: chi hien gia tri `next` nhan duoc (phai la chuoi, khong phai mang).
vi.mock("@/components/google-sign-in", () => ({
  GoogleSignIn: ({ next }: { next?: string }) => <div data-testid="gsi" data-type={typeof next}>{String(next)}</div>,
}));

import Landing from "@/app/page";

async function renderLanding(sp: { next?: string | string[]; error?: string | string[] }) {
  render(await Landing({ searchParams: Promise.resolve(sp) }));
}

describe("Landing next param", () => {
  it("chuoi duoc chuyen nguyen ven", async () => {
    await renderLanding({ next: "/p/arxiv-1706.03762" });
    expect(screen.getByTestId("gsi")).toHaveTextContent("/p/arxiv-1706.03762");
  });
  it("?next=a&next=b (mang) -> lay gia tri dau, van la chuoi", async () => {
    await renderLanding({ next: ["/p/a", "/p/b"] });
    const el = screen.getByTestId("gsi");
    expect(el.dataset.type).toBe("string");
    expect(el).toHaveTextContent("/p/a");
  });
  it("khong co next -> undefined", async () => {
    await renderLanding({});
    expect(screen.getByTestId("gsi").dataset.type).toBe("undefined");
  });
  it("error=login (ke ca dang mang) hien thong bao", async () => {
    await renderLanding({ error: ["login", "x"] });
    expect(screen.getByRole("alert")).toHaveTextContent("Đăng nhập chưa thành công");
  });
});
