"use client";

import { LogOut, Trash2, User } from "lucide-react";
import { useState } from "react";
import { useMe } from "@/components/me-context";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/client-api";
import { createSupabaseBrowser } from "@/lib/supabase/browser";

async function signOutAndLeave() {
  await createSupabaseBrowser().auth.signOut().catch(() => undefined);
  // Tai lai toan trang de xoa moi state cua phien cu.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/");
}

export function AccountMenu() {
  const { me } = useMe();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = me?.quota ?? null;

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
          <button aria-label="Tài khoản" className="flex min-h-11 min-w-0 items-center gap-2 rounded-[6px] px-1.5 hover:bg-accent md:min-h-8">
            {me?.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={me.avatar_url} alt="" className="size-6 shrink-0 rounded-full" referrerPolicy="no-referrer" />
            ) : (
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-border text-[12px]">
                {me ? me.email[0]?.toUpperCase() : <User className="size-3.5" />}
              </span>
            )}
            <span className="max-w-[140px] truncate text-[13px]">{me ? me.name || me.email : "Tài khoản"}</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          {me && q && (
            <>
              <DropdownMenuLabel className="font-normal">
                <span className="block truncate text-[13px]">{me.email}</span>
                {q.asks_left !== null && q.ingests_left !== null && (
                  <span className="mt-1 block text-[12px] text-muted-foreground">
                    Còn {q.asks_left}/{q.asks_limit} câu, {q.ingests_left}/{q.ingests_limit} bài hôm nay
                  </span>
                )}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem className="min-h-11 md:min-h-0" onSelect={() => void signOutAndLeave()}>
            <LogOut className="size-4" /> Đăng xuất
          </DropdownMenuItem>
          {me && (
            <DropdownMenuItem className="min-h-11 text-destructive md:min-h-0" onSelect={() => setConfirm(true)}>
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
