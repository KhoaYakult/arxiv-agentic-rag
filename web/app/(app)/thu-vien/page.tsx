"use client";

import { useState } from "react";
import { AddPaper } from "@/components/add-paper";
import { IngestProgress } from "@/components/ingest-progress";
import { LibraryError } from "@/components/library-error";
import { LibraryHeader } from "@/components/library-header";
import { usePapers } from "@/components/papers-context";
import { Shelf } from "@/components/shelf";
import { SummaryPanel } from "@/components/summary-panel";
import { BRAND } from "@/lib/brand";

export default function LibraryPage() {
  const { papers, loaded, error } = usePapers();
  const [picked, setPicked] = useState<string | null>(null);
  // Bai dang chon bien mat (bi xoa o tab khac) -> quay ve bai dau tien.
  const selectedId = papers.some((p) => p.paper_id === picked) ? picked : (papers[0]?.paper_id ?? null);
  // Chi coi la "trong" khi da tai thanh cong; loi tai thi bao loi, khong hien loi chao nguoi moi (#35).
  const empty = loaded && !error && papers.length === 0;
  return (
    <div className="theme-library flex h-full flex-col overflow-y-auto">
      <LibraryHeader />
      <main className="mx-auto box-border flex w-full max-w-[1400px] flex-col gap-8 px-5 pb-16 pt-8 md:px-12 md:pt-10">
        {empty ? (
          <>
            <div className="flex flex-col gap-2">
              <h1 className="font-literata text-[30px] font-medium md:text-[40px]">Thêm một bài báo để bắt đầu</h1>
              <p className="max-w-[560px] text-cream-2">{BRAND.tagline}</p>
            </div>
            <AddPaper />
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <h1 className="font-literata text-[30px] font-medium leading-[1.15] md:text-[40px]">Thư viện</h1>
              <span className="text-cream-3">Chọn một bài để xem tóm tắt.</span>
            </div>
            <LibraryError className="max-w-[560px]" />
            {papers.length > 0 && selectedId && (
              <div className="flex flex-wrap items-start gap-10">
                <div className="min-w-0 flex-[999_1_600px]">
                  <Shelf papers={papers} selectedId={selectedId} onSelect={setPicked} />
                </div>
                <div className="w-full flex-[1_1_340px] md:max-w-[420px]">
                  <SummaryPanel paperId={selectedId} />
                </div>
              </div>
            )}
          </>
        )}
        <IngestProgress />
      </main>
    </div>
  );
}
