// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Me } from "@/lib/types";

let currentMe: Me | null = null;
vi.mock("@/components/me-context", () => ({ useMe: () => ({ me: currentMe, refresh: async () => {} }) }));
vi.mock("@/components/papers-context", () => ({ usePapers: () => ({ startUpload: vi.fn(), startArxiv: vi.fn() }) }));

import { AddPaper } from "@/components/add-paper";

const meWith = (ingests_left: number | null): Me => ({
  email: "a@x.com", name: null, avatar_url: null, is_admin: ingests_left === null,
  quota: { asks_left: 5, asks_limit: 10, ingests_left, ingests_limit: 1, resets_at: "2026-12-05T17:00:00Z" },
});

describe("AddPaper quota", () => {
  it("het luot them bai: hien cau thong bao, khoa nut chon file va nut Them", () => {
    currentMe = meWith(0);
    render(<AddPaper />);
    expect(screen.getByText("Bạn đã dùng hết lượt thêm bài hôm nay. Bài đã có trong thư viện vẫn đọc được.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "chọn file" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Thêm" })).toBeDisabled();
  });
  it("con luot: hien so bai con lai; admin (null) khong hien", () => {
    currentMe = meWith(1);
    const { rerender } = render(<AddPaper />);
    expect(screen.getByText("Còn 1 bài hôm nay")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "chọn file" })).toBeEnabled();
    currentMe = meWith(null);
    rerender(<AddPaper />);
    expect(screen.queryByText(/bài hôm nay/)).toBeNull();
  });
});
