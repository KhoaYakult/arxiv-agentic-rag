"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CoverArt } from "@/components/cover-art";
import { usePapers } from "@/components/papers-context";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { categoryLabel, formatAuthors, paperCategoryKey, relativeTimeVi } from "@/lib/library";
import type { Paper } from "@/lib/types";
import { useSummary } from "@/lib/use-summary";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass";

export function PaperRow({
  paper,
  index,
  open,
  onToggle,
}: {
  paper: Paper;
  index: number;
  open: boolean;
  onToggle: () => void;
}) {
  const id = paper.paper_id;
  const href = `/p/${encodeURIComponent(id)}`;
  const regionId = `tt-${id}`;
  // Chi dung noi dung sau lan mo dau tien (khong tai khi chua mo); sau do giu de animation dong khong bi trong.
  const [seen, setSeen] = useState(open);
  if (open && !seen) setSeen(true);

  return (
    <li
      className="rise border-b border-[rgba(239,230,210,.1)] transition-colors duration-(--t-short) ease-(--ease) hover:bg-[rgba(239,230,210,.035)]"
      style={{ animationDelay: `${Math.min(index, 5) * 40}ms` }}
    >
      <div className="grid w-full grid-cols-[36px_minmax(0,1fr)] items-start gap-x-3 gap-y-2.5 px-1 py-5 md:grid-cols-[64px_minmax(0,1fr)_150px_auto] md:gap-x-5 md:px-2 md:py-[22px]">
        <span className="font-literata text-[18px] leading-[1.45] tabular-nums text-brass md:text-[22px] md:leading-[1.3]">
          {String(index + 1).padStart(2, "0")}
        </span>
        <span className="flex min-w-0 flex-col gap-1.5">
          <Link
            href={href}
            className={`font-literata text-[18px] font-medium leading-[1.3] text-cream underline decoration-transparent decoration-1 underline-offset-5 transition-[color,text-decoration-color] duration-(--t-short) ease-(--ease) wrap-anywhere hover:text-cream hover:decoration-brass/70 md:text-[21px] ${FOCUS}`}
          >
            {paper.title}
          </Link>
          {paper.abstract_preview && (
            <span
              aria-hidden={open || undefined}
              className="truncate text-[14px] text-cream-3 transition-opacity duration-(--t-short) ease-(--ease)"
              style={{ opacity: open ? 0 : 1 }}
            >
              {paper.abstract_preview}
            </span>
          )}
        </span>
        <div className="col-start-2 flex items-center justify-between gap-3 md:contents">
          <span className="flex flex-wrap gap-x-2 gap-y-0.5 text-[12.5px] text-cream-3 md:flex-col md:items-end md:gap-1 md:pt-1">
            <span>{categoryLabel(paperCategoryKey(paper))}</span>
            <span>{relativeTimeVi(paper.created_at)}</span>
          </span>
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={regionId}
            className={`press inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] md:h-9 md:min-h-0 ${FOCUS} ${
              open
                ? "border-brass/60 bg-brass/15 text-[#e8d9ae]"
                : "border-[rgba(239,230,210,.16)] text-cream-2 hover:border-brass/60 hover:text-cream"
            }`}
          >
            <span>{open ? "Thu gọn" : "Tóm tắt"}</span>
            <ChevronDown
              aria-hidden="true"
              className="size-3.5 transition-transform duration-(--t-short) ease-(--ease)"
              style={{ transform: `rotate(${open ? 180 : 0}deg)` }}
            />
          </button>
        </div>
      </div>
      <div
        id={regionId}
        role="region"
        aria-label={`Tóm tắt: ${paper.title}`}
        inert={!open}
        aria-hidden={!open || undefined} // Safari cu bo qua inert
        className="grid"
        style={{
          gridTemplateRows: open ? "1fr" : "0fr",
          opacity: open ? 1 : 0,
          transitionProperty: "grid-template-rows, opacity",
          transitionTimingFunction: "var(--ease)",
          transitionDuration: open ? "420ms, 220ms" : "280ms, 160ms",
        }}
      >
        <div className="min-h-0 overflow-hidden">{seen && <Peek paper={paper} open={open} href={href} />}</div>
      </div>
    </li>
  );
}

function Peek({ paper, open, href }: { paper: Paper; open: boolean; href: string }) {
  const { state, data, retry } = useSummary(paper.paper_id, open);
  const authors = formatAuthors(data?.authors);
  const byline = [authors, data?.arxiv_id].filter((x): x is string => !!x);
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-4 gap-y-3 px-1 pb-7 md:grid-cols-[64px_132px_minmax(0,1fr)] md:gap-x-5 md:px-2">
      <CoverArt
        paperId={paper.paper_id}
        className="h-32 w-24 md:col-start-2 md:row-span-3 md:row-start-1 md:h-44 md:w-33"
      />
      <span className="text-[13.5px] text-cream-3 md:col-start-3">
        {byline.map((b, i) => (
          <span key={b}>
            {i > 0 && " · "}
            {b === data?.arxiv_id ? <span className="font-mono">{b}</span> : b}
          </span>
        ))}
      </span>
      <div className="col-span-2 md:col-span-1 md:col-start-3">
        {state === "loading" && <Skeleton />}
        {state === "error" && (
          <div className="flex flex-col items-start gap-2">
            <p className="text-cream-2">Chưa tải được tóm tắt.</p>
            <button
              type="button"
              onClick={retry}
              className={`press min-h-11 rounded-lg border border-brass/60 px-4 hover:bg-band md:min-h-9 ${FOCUS}`}
            >
              Thử lại
            </button>
          </div>
        )}
        {state === "ok" &&
          (data?.abstract ? (
            <p className="max-w-[62ch] font-literata text-[16px] leading-[1.7] text-[#e9e0cb] md:text-[17px] md:leading-[1.75]">
              {data.abstract}
            </p>
          ) : (
            <p className="text-cream-2">Bài này chưa có tóm tắt.</p>
          ))}
      </div>
      <div className="col-span-2 flex flex-wrap items-center gap-2.5 pt-1 md:col-span-1 md:col-start-3">
        <Link
          href={href}
          className={`press inline-flex min-h-11 items-center rounded-[10px] bg-brass px-5 font-semibold text-library hover:bg-brass-hover ${FOCUS}`}
        >
          Đọc bài này
        </Link>
        {paper.arxiv_id && (
          <a
            href={`https://arxiv.org/abs/${paper.arxiv_id}`}
            target="_blank"
            rel="noopener noreferrer"
            className={`press inline-flex min-h-11 items-center rounded-[10px] px-3.5 text-[14px] text-cream-2 hover:bg-[rgba(239,230,210,.07)] ${FOCUS}`}
          >
            Mở trên arXiv ↗
          </a>
        )}
        {paper.can_delete && <DeleteButton paper={paper} />}
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div role="status" aria-label="Đang tải tóm tắt" className="flex max-w-[62ch] flex-col gap-2.5 py-1.5">
      <span className="h-[7px] rounded-[3px] bg-paper-line/25" />
      <span className="h-[7px] rounded-[3px] bg-paper-line/25" />
      <span className="h-[7px] w-2/3 rounded-[3px] bg-paper-line/25" />
    </div>
  );
}

// Luong xoa chuyen tu sidebar: AlertDialog xac nhan, loi hien trong hop thoai, thanh cong thi dong bi go khoi danh sach.
function DeleteButton({ paper }: { paper: Paper }) {
  const { removePaper } = usePapers();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmDelete() {
    if (deleting) return;
    setError(null);
    setDeleting(true);
    try {
      await removePaper(paper.paper_id);
      setOpen(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => { setError(null); setOpen(true); }}
        className={`press inline-flex min-h-11 items-center rounded-[10px] px-3.5 text-[14px] text-destructive hover:bg-[rgba(239,230,210,.07)] ${FOCUS}`}
      >
        Xoá bài
      </button>
      <AlertDialog open={open} onOpenChange={(o) => { if (!o && !deleting) { setOpen(false); setError(null); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xoá bài báo này?</AlertDialogTitle>
            <AlertDialogDescription>
              “{paper.title}” và mọi đoạn đã lập chỉ mục sẽ bị xoá. Không hoàn tác được.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && <p className="text-[13px] text-destructive">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting} className="h-11 md:h-8">Huỷ</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              className="h-11 md:h-8"
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
            >
              {deleting ? "Đang xoá…" : "Xoá"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
