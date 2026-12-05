// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const signInWithOAuth = vi.fn().mockResolvedValue({ error: null });
vi.mock("@/lib/supabase/browser", () => ({ createSupabaseBrowser: () => ({ auth: { signInWithOAuth } }) }));

import { GoogleSignIn } from "@/components/google-sign-in";

describe("GoogleSignIn", () => {
  beforeEach(() => signInWithOAuth.mockClear());

  it("dang nhap Google, redirect ve callback kem next an toan", async () => {
    render(<GoogleSignIn next="/p/arxiv-1706.03762" />);
    await userEvent.click(screen.getByRole("button", { name: "Đăng nhập bằng Google" }));
    const arg = signInWithOAuth.mock.calls[0][0];
    expect(arg.provider).toBe("google");
    expect(arg.options.redirectTo).toBe(`${location.origin}/auth/callback?next=%2Fp%2Farxiv-1706.03762`);
  });

  it("next doc hai (//evil.com) bi thay bang /thu-vien", async () => {
    render(<GoogleSignIn next="//evil.com" />);
    await userEvent.click(screen.getByRole("button", { name: "Đăng nhập bằng Google" }));
    expect(signInWithOAuth.mock.calls[0][0].options.redirectTo).toContain("next=%2Fthu-vien");
  });
});
