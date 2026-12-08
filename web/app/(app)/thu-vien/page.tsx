"use client";

import { AddPaper } from "@/components/add-paper";
import { LibraryError } from "@/components/library-error";
import { IngestProgress } from "@/components/ingest-progress";
import { LibraryHeader } from "@/components/library-header";
import { PaperIndex } from "@/components/paper-index";
import { usePapers } from "@/components/papers-context";
import { BRAND } from "@/lib/brand";

export default function LibraryPage() {
  const { papers, loaded, error } = usePapers();
  // Chi coi la "trong" khi da tai thanh cong; loi tai thi bao loi, khong hien loi chao nguoi moi (#35).
  const empty = loaded && !error && papers.length === 0;
  return (
    <div className="theme-library flex h-full flex-col overflow-y-auto">
      <LibraryHeader />
      <main className="mx-auto box-border flex w-full max-w-[1120px] flex-col gap-7 px-5 pb-16 pt-8 md:px-12 md:pt-12">
        {empty ? (
          <>
            <div className="flex flex-col gap-2">
              <h1 className="font-literata text-[30px] font-medium md:text-[40px]">Thêm một bài báo để bắt đầu</h1>
              <p className="max-w-[560px] text-cream-2">{BRAND.tagline}</p>
            </div>
            <AddPaper />
            {/* Thu vien trong: bai dang xu ly khong co toast (toast chi bao khi o trang khac), nen hien tien trinh ngay duoi o them bai. */}
            <IngestProgress />
          </>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <h1 className="font-literata text-[36px] font-medium leading-[1.05] tracking-[-0.02em] md:text-[56px]">Thư viện</h1>
              {papers.length > 0 && (
                <span className="max-w-[520px] text-[14px] text-cream-3">
                  {papers.length} bài. Bấm “Tóm tắt” để xem nhanh, bấm tên bài để đọc.
                </span>
              )}
            </div>
            <LibraryError className="max-w-[560px]" />
            {/* Dialog them bai da dong van phai thay bai dang xu ly / loi (khong co toast tren trang nay). */}
            <IngestProgress />
            {papers.length > 0 && <PaperIndex papers={papers} />}
          </>
        )}
      </main>
    </div>
  );
}
