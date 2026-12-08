// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "@/lib/types";

const calls: string[] = [];
const deleteMe = vi.fn();
const signOut = vi.fn();
let currentMe: Me | null = null;

vi.mock("@/components/me-context", () => ({ useMe: () => ({ me: currentMe, refresh: async () => {} }) }));
vi.mock("@/lib/client-api", () => ({ api: { deleteMe: (...a: unknown[]) => deleteMe(...a) } }));
vi.mock("@/lib/supabase/browser", () => ({ createSupabaseBrowser: () => ({ auth: { signOut: (...a: unknown[]) => signOut(...a) } }) }));

import { AccountMenu } from "@/components/account-menu";

const assign = vi.fn();
const makeMe = (over: Partial<Me["quota"]> = {}): Me => ({
  email: "a@x.com", name: "An", avatar_url: null, is_admin: false,
  quota: { asks_left: 3, asks_limit: 10, ingests_left: 1, ingests_limit: 1, resets_at: "2026-12-05T17:00:00Z", ...over },
});

// Radix can vai API ma jsdom khong co (chi them o file nay).
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => {};
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  calls.length = 0;
  deleteMe.mockReset().mockImplementation(async () => { calls.push("deleteMe"); });
  signOut.mockReset().mockImplementation(async () => { calls.push("signOut"); });
  assign.mockReset().mockImplementation((url: string) => { calls.push(`assign:${url}`); });
  vi.stubGlobal("location", { ...window.location, assign });
});
afterEach(() => vi.unstubAllGlobals());

async function openMenu() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: /^Tài khoản/ }));
  return user;
}

describe("AccountMenu", () => {
  it("xoa tai khoan: deleteMe -> signOut -> assign('/') theo thu tu", async () => {
    currentMe = makeMe();
    render(<AccountMenu />);
    const user = await openMenu();
    await user.click(await screen.findByRole("menuitem", { name: /Xoá tài khoản của tôi/ }));
    await user.click(await screen.findByRole("button", { name: "Xoá tài khoản" }));
    await waitFor(() => expect(calls).toEqual(["deleteMe", "signOut", "assign:/"]));
  });

  it("deleteMe loi: hien thong bao, khong dang xuat, hop thoai van mo", async () => {
    currentMe = makeMe();
    deleteMe.mockRejectedValue(new Error("Máy chủ gặp lỗi. Hãy thử lại."));
    render(<AccountMenu />);
    const user = await openMenu();
    await user.click(await screen.findByRole("menuitem", { name: /Xoá tài khoản của tôi/ }));
    await user.click(await screen.findByRole("button", { name: "Xoá tài khoản" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Máy chủ gặp lỗi. Hãy thử lại.");
    expect(signOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("admin (asks_left null) khong co dong 'Con ...'", async () => {
    currentMe = makeMe({ asks_left: null, ingests_left: null });
    render(<AccountMenu />);
    await openMenu();
    expect(await screen.findByText("a@x.com")).toBeInTheDocument();
    expect(screen.queryByText(/^Còn /)).toBeNull();
  });

  it("nguoi dung thuong thay dong quota", async () => {
    currentMe = makeMe();
    render(<AccountMenu />);
    await openMenu();
    expect(await screen.findByText("Còn 3/10 câu, 1/1 bài hôm nay")).toBeInTheDocument();
  });

  it("me = null: van co nut Tai khoan va Dang xuat hoat dong, khong co Xoa tai khoan", async () => {
    currentMe = null;
    render(<AccountMenu />);
    const user = await openMenu();
    expect(screen.queryByRole("menuitem", { name: /Xoá tài khoản/ })).toBeNull();
    await user.click(await screen.findByRole("menuitem", { name: /Đăng xuất/ }));
    await waitFor(() => expect(calls).toEqual(["signOut", "assign:/"]));
  });

  it("nut Tai khoan co ten truy cap kem so cau con lai", () => {
    currentMe = makeMe({ asks_left: 9 });
    render(<AccountMenu />);
    expect(screen.getByRole("button", { name: /còn 9\/10 câu/ })).toBeInTheDocument();
    expect(screen.getByTestId("quota-ring")).toBeInTheDocument();
  });

  it("admin: ten nut chi la 'Tài khoản', khong co vong", () => {
    currentMe = makeMe({ asks_left: null, ingests_left: null });
    render(<AccountMenu />);
    expect(screen.getByRole("button", { name: "Tài khoản" })).toBeInTheDocument();
    expect(screen.queryByTestId("quota-ring")).toBeNull();
  });

  it("menu co thanh tien do va dong 'Lượt mới lúc 0 giờ'", async () => {
    currentMe = makeMe();
    render(<AccountMenu />);
    await openMenu();
    expect(await screen.findByText("Lượt mới lúc 0 giờ")).toBeInTheDocument();
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "3");
    expect(bar).toHaveAttribute("aria-valuemax", "10");
  });
});
