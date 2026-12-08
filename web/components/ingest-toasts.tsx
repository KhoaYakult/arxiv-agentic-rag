"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { type IngestJob, usePapers } from "@/components/papers-context";

const MAX_VISIBLE = 3;
const AUTO_DISMISS_MS = 6000;
const EXIT_MS = 150; // khop .toast-out trong globals.css

function openPaperId(pathname: string | null): string | null {
  const m = /^\/p\/([^/]+)/.exec(pathname ?? "");
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

function Toast({ job, leaving, onDismiss }: { job: IngestJob; leaving: boolean; onDismiss: (j: IngestJob) => void }) {
  // Bai san sang tu dong tat sau 6 giay; bai loi o lai den khi nguoi dung dong.
  useEffect(() => {
    if (job.status !== "ready" || leaving) return;
    const t = setTimeout(() => onDismiss(job), AUTO_DISMISS_MS);
    return () => clearTimeout(t);
  }, [job, leaving, onDismiss]);
  return (
    <div
      data-state={leaving ? "leaving" : "open"}
      className={`pointer-events-auto flex w-full items-start gap-2 rounded-[12px] border border-[rgba(239,230,210,.12)] bg-[#1d3529] py-3 pl-4 pr-1.5 text-[#efe6d2] shadow-[0_20px_40px_rgba(0,0,0,.45)] ${
        leaving ? "toast-out" : "toast-in"
      }`}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="line-clamp-2 font-literata text-[14px] font-medium leading-snug wrap-anywhere">{job.title}</span>
        {job.status === "ready" ? (
          <span className="flex flex-wrap items-center gap-x-3 text-[13px] text-[#cfc6b2]">
            <span>Đã sẵn sàng</span>
            {job.paperId && (
              <Link
                href={`/p/${encodeURIComponent(job.paperId)}`}
                onClick={() => onDismiss(job)} // mo bai roi thi toast het viec
                className="inline-flex min-h-11 items-center font-medium text-[#d9b86c] hover:text-[#e6c77f] hover:underline md:min-h-6"
              >
                Mở bài
              </Link>
            )}
          </span>
        ) : job.status === "failed" ? (
          <span className="text-[13px] leading-snug text-[#f0a39a] wrap-anywhere">{job.error}</span>
        ) : (
          <span className="text-[13px] text-[#cfc6b2]">Đang xử lý…</span>
        )}
      </div>
      <button
        type="button"
        aria-label="Đóng"
        onClick={() => onDismiss(job)}
        className="press grid size-11 shrink-0 place-items-center rounded-[8px] text-[#b9b09c] transition-colors hover:bg-[rgba(239,230,210,.08)] hover:text-[#efe6d2] md:size-7"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

// Thong bao ngan o goc tren phai, dung chung ca app: bai xong khi nguoi dung dang o noi khac (job.notify).
// Tru bai dang mo. Toi da 3 cai, moi nhat o tren.
export function IngestToasts() {
  const { ingests, dismissIngest } = usePapers();
  const currentPaperId = openPaperId(usePathname());
  // Toast vua dong: giu lai EXIT_MS de chay hieu ung thoat (dismissIngest bo job ngay lap tuc).
  const [leaving, setLeaving] = useState<IngestJob[]>([]);

  const dismiss = useCallback(
    (job: IngestJob) => {
      setLeaving((l) => (l.some((x) => x.key === job.key) ? l : [...l, job]));
      dismissIngest(job.key);
      setTimeout(() => setLeaving((l) => l.filter((x) => x.key !== job.key)), EXIT_MS);
    },
    [dismissIngest],
  );

  const leavingKeys = new Set(leaving.map((j) => j.key));
  const visible = ingests
    .filter((j) => j.notify && !(currentPaperId && j.paperId === currentPaperId) && !leavingKeys.has(j.key))
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, MAX_VISIBLE);
  const rows = [...visible.map((job) => ({ job, leaving: false })), ...leaving.map((job) => ({ job, leaving: true }))].sort(
    (a, b) => b.job.startedAt - a.job.startedAt,
  );

  return (
    <div
      role="region"
      aria-label="Thông báo"
      aria-live="polite"
      className="pointer-events-none fixed right-3 top-3 z-[60] flex w-[min(360px,calc(100vw-24px))] flex-col gap-2 md:right-5 md:top-5"
    >
      {rows.map((r) => (
        <Toast key={r.job.key} job={r.job} leaving={r.leaving} onDismiss={dismiss} />
      ))}
    </div>
  );
}
