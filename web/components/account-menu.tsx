"use client";

import { LogOut, Trash2 } from "lucide-react";
import { useState } from "react";
import { AvatarQuota } from "@/components/avatar-quota";
import { useMe } from "@/components/me-context";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/client-api";
import { createSupabaseBrowser } from "@/lib/supabase/browser";

async function signOutAndLeave() {
  await createSupabaseBrowser().auth.signOut().catch(() => undefined);
  // Tai lai toan trang de xoa moi state cua phien cu.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/");
}

function barFraction(left: number | null, limit: number | null): number {
  return left !== null && limit ? Math.min(1, Math.max(0, left / limit)) : 0;
}

export function AccountMenu() {
  const { me } = useMe();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = me?.quota ?? null;
  const hasRing = q !== null && q.asks_left !== null;

  async function deleteAccount() {
    setBusy(true);
    setError(null);
    try {
      await api.deleteMe();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      return;
    }
    // Da xoa xong tren server: dang xuat de token cu khong con dung duoc, roi tai lai trang.
    await signOutAndLeave();
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            aria-label={hasRing && q ? `Tài khoản, còn ${q.asks_left}/${q.asks_limit} câu hôm nay` : "Tài khoản"}
            className="press grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass md:size-10"
          >
            <AvatarQuota me={me} />
          </button>
        </DropdownMenuTrigger>
        {/* Mo 220 ms (mo + truot 6 px + phong .98 -> 1), đóng 150 ms; ghi de thoi luong mac dinh cua shadcn. */}
        <DropdownMenuContent
          align="end"
          sideOffset={10}
          className="w-[280px] min-w-0 rounded-[14px] border border-[rgba(239,230,210,.12)] bg-[#1d3529] p-3.5 text-[#efe6d2] shadow-[0_20px_40px_rgba(0,0,0,.45)] ring-0 ease-(--ease) duration-[220ms] data-[side=bottom]:data-open:slide-in-from-top-[6px] data-open:zoom-in-[.98] data-closed:duration-150 data-closed:zoom-out-[.98]"
        >
          {me && (
            <div className="flex items-center gap-2.5 px-1 pb-3">
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-medium">{me.name || me.email}</span>
                <span className="block truncate text-[12.5px] text-[#b9b09c]">{me.email}</span>
              </span>
            </div>
          )}
          {me && q && q.asks_left !== null && q.ingests_left !== null && (
            <div className="flex flex-col gap-2 rounded-[10px] bg-[#15291f] p-3">
              <span className="text-[13px]">
                Còn {q.asks_left}/{q.asks_limit} câu, {q.ingests_left}/{q.ingests_limit} bài hôm nay
              </span>
              <span
                role="progressbar"
                aria-label="Câu hỏi còn lại hôm nay"
                aria-valuemin={0}
                aria-valuemax={q.asks_limit ?? 0}
                aria-valuenow={q.asks_left}
                className="block h-1 overflow-hidden rounded-[2px] bg-[rgba(239,230,210,.1)]"
              >
                <span
                  className="block h-full origin-left bg-[#d9b86c]"
                  style={{ transform: `scaleX(${barFraction(q.asks_left, q.asks_limit)})`, transition: "transform var(--t-long) var(--ease)" }}
                />
              </span>
              <span className="text-[12px] text-[#b9b09c]">Lượt mới lúc 0 giờ</span>
            </div>
          )}
          <DropdownMenuItem className="press mt-1 min-h-11 px-2.5 text-[14px] md:min-h-[38px]" onSelect={() => void signOutAndLeave()}>
            <LogOut className="size-4" /> Đăng xuất
          </DropdownMenuItem>
          {me && (
            <DropdownMenuItem className="press min-h-11 px-2.5 text-[14px] text-destructive md:min-h-[38px]" onSelect={() => setConfirm(true)}>
              <Trash2 className="size-4" /> Xoá tài khoản của tôi
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirm} onOpenChange={(o) => { if (busy) return; setConfirm(o); if (!o) setError(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xoá tài khoản?</AlertDialogTitle>
            <AlertDialogDescription>
              Cuộc trò chuyện, lượt dùng và tài khoản của bạn sẽ bị xoá vĩnh viễn. Bài báo bạn đã thêm vẫn ở lại thư viện chung.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && <p role="alert" className="text-[14px] text-destructive">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy} className="h-11 md:h-8">Huỷ</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void deleteAccount();
              }}
              className="h-11 bg-destructive md:h-8"
            >
              {busy ? "Đang xoá…" : "Xoá tài khoản"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
