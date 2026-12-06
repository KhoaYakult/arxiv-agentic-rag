"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import { formatAuthors } from "@/lib/library";
import type { PaperSummary } from "@/lib/types";

// Ket qua gan voi id bai; khac id bai dang hien = dang tai (khong can setState dong bo trong effect).
type Result = { id: string; kind: "error" } | { id: string; kind: "ok"; data: PaperSummary };

export function SummaryPanel({ paperId }: { paperId: string }) {
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Chi nhan tra loi cua bai dang hien (#29): doi bai thi cleanup danh dau tra loi tre la bo.
    let live = true;
    api.summary(paperId).then(
      (data) => { if (live) setResult({ id: paperId, kind: "ok", data }); },
      () => { if (live) setResult({ id: paperId, kind: "error" }); },
    );
    return () => { live = false; };
  }, [paperId, attempt]);

  const state = result && result.id === paperId ? result : ({ kind: "loading" } as const);

  return (
    <section aria-busy={state.kind === "loading"} className="flex flex-col gap-3.5 rounded-xl bg-panel p-6 md:p-7">
      {/* Chi dong nay duoc doc to khi doi bai (khong doc ca doan tom tat dai). */}
      <p role="status" aria-live="polite" className="sr-only">
        {state.kind === "loading" && "Đang tải tóm tắt"}
        {state.kind === "error" && "Không tải được tóm tắt"}
        {state.kind === "ok" && `Đã tải tóm tắt: ${state.data.title}`}
      </p>
      {state.kind === "loading" && (
        <div aria-label="Đang tải tóm tắt" className="flex flex-col gap-3">
          <div className="h-6 w-3/4 animate-pulse rounded bg-band" />
          <div className="h-24 animate-pulse rounded bg-band" />
        </div>
      )}
      {state.kind === "error" && (
        <div className="flex flex-col items-start gap-3">
          <p>Chưa tải được tóm tắt.</p>
          <button
            type="button"
            onClick={() => { setResult(null); setAttempt((n) => n + 1); }}
            className="min-h-11 rounded-lg border border-brass/60 px-4 hover:bg-band focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass md:min-h-9"
          >
            Thử lại
          </button>
        </div>
      )}
      {state.kind === "ok" && <SummaryBody s={state.data} />}
    </section>
  );
}

function SummaryBody({ s }: { s: PaperSummary }) {
  const authors = formatAuthors(s.authors);
  const meta = [s.arxiv_id ? `arXiv ${s.arxiv_id}` : null, s.num_pages ? `${s.num_pages} trang` : null].filter(
    (m): m is string => m !== null,
  );
  return (
    <>
      {meta.length > 0 && (
        <div className="text-[13px] text-cream-3">
          {meta.map((m, i) => (
            <span key={m}>
              {i > 0 && " · "}
              <span>{m}</span>
            </span>
          ))}
        </div>
      )}
      <h2 className="font-literata text-[22px] font-medium leading-[1.3] wrap-anywhere md:text-[24px]">{s.title}</h2>
      {authors && <span className="text-[14px] text-cream-3">{authors}</span>}
      {s.abstract ? (
        <p className="font-literata text-[16px] leading-[1.65]">{s.abstract}</p>
      ) : (
        <p className="text-cream-2">Bài này chưa có tóm tắt.</p>
      )}
      <div className="flex flex-wrap items-center gap-3 pt-1.5">
        <Link
          href={`/p/${encodeURIComponent(s.paper_id)}`}
          className="inline-flex min-h-11 items-center rounded-lg bg-brass px-5 font-medium text-library hover:bg-brass-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
        >
          Hỏi bài này
        </Link>
        {s.arxiv_id && (
          <a
            href={`https://arxiv.org/abs/${s.arxiv_id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-[6px] px-1 text-[14px] text-brass hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass md:min-h-6"
          >
            Mở trên arXiv
          </a>
        )}
      </div>
    </>
  );
}
