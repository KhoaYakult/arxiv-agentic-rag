"use client";

import Link from "next/link";
import { AccountMenu } from "@/components/account-menu";
import { AddPaper } from "@/components/add-paper";
import { IngestProgress } from "@/components/ingest-progress";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { BRAND } from "@/lib/brand";

export function LibraryHeader() {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[rgba(239,230,210,.12)] px-5 py-4 md:px-12 md:py-5">
      <Link
        href="/thu-vien"
        className="flex min-h-11 items-center rounded-[6px] font-literata text-[22px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
      >
        {BRAND.name}
      </Link>
      <div className="flex items-center gap-3">
        <Dialog>
          <DialogTrigger asChild>
            <button
              type="button"
              className="min-h-11 rounded-lg bg-brass px-4 font-medium text-library hover:bg-brass-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass md:min-h-10"
            >
              Thêm bài báo
            </button>
          </DialogTrigger>
          {/* Dialog portal ra body, ngoai .theme-library cua trang -> tu gan class de co mau moi. */}
          <DialogContent className="theme-library max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-[760px]">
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
