"use client";

import { useState } from "react";
import { createSupabaseBrowser } from "@/lib/supabase/browser";
import { safeNextPath } from "@/lib/validate";

// Nut dang nhap Google. `next` luon qua safeNextPath; "/" (gia tri an toan mac dinh) doi thanh /thu-vien.
export function GoogleSignIn({ next }: { next?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function signIn() {
    setBusy(true);
    setError(null);
    const target = safeNextPath(next ?? "/thu-vien");
    const dest = target === "/" ? "/thu-vien" : target;
    try {
      const { error } = await createSupabaseBrowser().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(dest)}` },
      });
      if (error) throw error;
      // Thanh cong: trinh duyet dang chuyen sang Google, giu nut khoa.
    } catch {
      // Mang rot / thieu env Supabase: mo lai nut va bao loi thay vi ket "busy" mai.
      setError("Chưa mở được trang đăng nhập Google. Hãy thử lại.");
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col items-start gap-2">
      <button
        onClick={() => void signIn()}
        disabled={busy}
        className="flex min-h-11 items-center gap-2 rounded-[8px] bg-foreground px-5 text-[15px] font-medium text-background disabled:opacity-60"
      >
        Đăng nhập bằng Google
      </button>
      {error && <p role="alert" className="text-[14px] text-destructive">{error}</p>}
    </div>
  );
}
