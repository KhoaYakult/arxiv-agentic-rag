"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { AccountMenu } from "@/components/account-menu";
import { AddPaper } from "@/components/add-paper";
import { IngestProgress } from "@/components/ingest-progress";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { BRAND } from "@/lib/brand";

// Deep link /thu-vien?them=1 (giu lai co chu y, khong con link nao trong app tro toi; dung cho loi tat/bookmark):
// mo hop thoai "Them bai bao" roi bo tham so, de F5 / nut quay lai khong mo lai. useSearchParams nam trong Suspense rieng (Next 16:
// prerender trang) nen phan con lai cua header van duoc dung san.
function OpenOnParam({ onOpen }: { onOpen: () => void }) {
  const params = useSearchParams();
  const router = useRouter();
  const wantsOpen = params.get("them") === "1";
  useEffect(() => {
    if (!wantsOpen) return;
    onOpen();
    router.replace("/thu-vien");
  }, [wantsOpen, onOpen, router]);
  return null;
}

export function LibraryHeader() {
  const [open, setOpen] = useState(false);
  const openDialog = useCallback(() => setOpen(true), []);
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[rgba(239,230,210,.12)] px-5 py-4 md:px-12 md:py-5">
      <Link
        href="/thu-vien"
        className="flex min-h-11 items-center rounded-[6px] font-literata text-[22px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
      >
        {BRAND.name}
      </Link>
      <div className="flex items-center gap-3">
        <Suspense fallback={null}>
          <OpenOnParam onOpen={openDialog} />
        </Suspense>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <button
              type="button"
              className="press min-h-11 rounded-lg bg-brass px-4 font-medium text-library hover:bg-brass-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass md:min-h-10"
            >
              Thêm bài báo
            </button>
          </DialogTrigger>
          <DialogContent
            className="theme-library max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto duration-220 data-closed:duration-150 data-open:slide-in-from-bottom-[6px]! data-open:zoom-in-98! data-closed:slide-out-to-bottom-[6px]! data-closed:zoom-out-98! sm:max-w-[760px]"
          >
            <DialogTitle className="font-literata text-[20px] font-medium">Thêm bài báo</DialogTitle>
            <DialogDescription className="sr-only">Tải lên file PDF hoặc nhập mã arXiv.</DialogDescription>
            <AddPaper />
            <IngestProgress />
          </DialogContent>
        </Dialog>
        <AccountMenu />
      </div>
    </header>
  );
}
