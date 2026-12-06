"use client";

import { useState } from "react";
import { createSupabaseBrowser } from "@/lib/supabase/browser";
import { safeNextPath } from "@/lib/validate";

const VARIANT = {
  plain: "min-h-11 rounded-[8px] bg-foreground px-5 text-[15px] font-medium text-background",
  primary: "min-h-[52px] rounded-[10px] bg-brass px-6 text-[16px] font-semibold text-library shadow-[0_10px_24px_rgba(0,0,0,.3)] transition hover:-translate-y-px hover:bg-brass-hover",
  outline: "min-h-11 whitespace-nowrap rounded-[8px] border border-brass/60 px-3 text-[13px] sm:px-4 sm:text-[14px] text-cream md:min-h-10",
} as const;

// Nut dang nhap Google. `next` luon qua safeNextPath; "/" (gia tri an toan mac dinh) doi thanh /thu-vien.
export function GoogleSignIn({
  next,
  variant = "plain",
  label = "Đăng nhập bằng Google",
}: {
  next?: string;
  variant?: keyof typeof VARIANT;
  label?: string;
}) {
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
        className={`flex items-center gap-2 disabled:opacity-60 ${VARIANT[variant]}`}
      >
        {label}
      </button>
      {error && <p role="alert" className="text-[14px] text-destructive">{error}</p>}
    </div>
  );
}
