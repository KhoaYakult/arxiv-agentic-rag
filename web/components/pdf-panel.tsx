"use client";

import { ChevronLeft, ChevronRight, Minus, Plus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import type { PdfTarget } from "@/components/paper-view";
import { ApiCallError, api } from "@/lib/client-api";
import { findHighlight } from "@/lib/pdf-highlight";
import { plainQuote } from "@/lib/plain-quote";

// pdfjs-dist la dependency truc tiep va PHAI trung phien ban ma react-pdf ghim (xem package.json cua react-pdf).
// Dung build LEGACY (Safari/iOS < 18): worker o day + alias "pdfjs-dist" -> legacy/build/pdf.mjs trong
// next.config.ts. Doi phien ban pdfjs-dist thi giu ca hai cho khop va kiem tra lai tren Safari cu.
pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const ICON_BTN = "grid size-11 place-items-center rounded-[6px] press hover:bg-accent md:size-8";
const FOOT_BTN = "flex min-h-11 items-center gap-1 px-2 hover:text-foreground disabled:opacity-40 md:min-h-6";

// embedded: nam trong cot PDF cua man doc (lap day cot, khong nut dong: dong = doi sang "Chat" o cong tac bo cuc).
// fullscreen: che toan man hinh (man hep), co nut dong + phim Escape.
export function PdfPanel({
  paperId, target, onClose, fullscreen = false, embedded = false,
}: { paperId: string; target: PdfTarget; onClose?: () => void; fullscreen?: boolean; embedded?: boolean }) {
  const closable = !embedded && onClose !== undefined;
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retried, setRetried] = useState(false);
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(target.page);
  const [scale, setScale] = useState(1);
  // items gan voi so trang cua chung: sang trang khac roi quay lai khong duoc dung text cu.
  const [text, setText] = useState<{ page: number; items: string[] } | null>(null);
  const [width, setWidth] = useState(560);
  const [seenToken, setSeenToken] = useState(target.token);
  const scroller = useRef<HTMLDivElement>(null);
  const scrolledFor = useRef<string | null>(null); // moi (token, trang) chi cuon toi doan to 1 lan

  // Bam trich dan khac (token moi) -> nhay ve trang cua trich dan do. Dieu chinh state ngay luc render
  // (cach React khuyen dung thay cho useEffect + setState).
  if (seenToken !== target.token) {
    setSeenToken(target.token);
    setPage(target.page);
    setText(null);
  }

  const loadUrl = useCallback(async () => {
    try {
      setUrl((await api.pdfUrl(paperId)).url);
      setError(null);
    } catch (e) {
      const err = e as ApiCallError;
      setError(err.code === "not_found" ? "Bài này không có bản PDF gốc." : err.message);
    }
  }, [paperId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadUrl();
  }, [loadUrl]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // Do lai chieu rong trang tre 120 ms: keo thanh chia / doi bo cuc lien tuc doi kich thuoc cot, khong ve lai canvas moi khung.
    // Cot dang bi an (rong < 100 px) thi giu nguyen, de khong thu nho roi phong to lai trang.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const apply = () => {
      if (el.clientWidth < 100) return;
      const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0;
      setWidth(Math.min(900, Math.max(280, el.clientWidth - pad * 2))); // toi da 900: man PDF rong khong phong trang qua co
    };
    const ro = new ResizeObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(apply, 120);
    });
    ro.observe(el);
    apply();
    return () => {
      if (timer) clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!closable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !e.isComposing) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closable, onClose]);

  const onTargetPage = page === target.page && target.quote.length > 0;
  const pageItems = text && text.page === page ? text.items : null;
  const highlight = useMemo(() => {
    if (!onTargetPage || !pageItems) return null;
    try {
      return findHighlight(pageItems, target.quote);
    } catch {
      return null; // khong bao gio de loi to lam hong panel: coi nhu khong tim thay
    }
  }, [onTargetPage, pageItems, target.quote]);
  const quoteText = useMemo(() => plainQuote(target.quote), [target.quote]);
  const missed = onTargetPage && pageItems !== null && pageItems.length > 0 && highlight === null;

  const renderText = useCallback(
    ({ str, itemIndex }: { str: string; itemIndex: number }) =>
      highlight?.has(itemIndex) ? `<mark class="pdf-mark">${escapeHtml(str)}</mark>` : escapeHtml(str),
    [highlight],
  );

  const onGetText = useCallback(
    ({ items: its }: { items: Array<{ str: string } | object> }) =>
      setText({ page, items: its.map((it) => ("str" in it ? it.str : "")) }),
    [page],
  );

  // Cuon (trong chinh khung scroller) toi doan to dung 1 lan cho moi token; zoom / resize / go phim
  // re-render text layer cung khong keo lai.
  const onTextLayerRendered = useCallback(() => {
    const box = scroller.current;
    const id = `${target.token}:${page}`;
    if (!box || scrolledFor.current === id) return;
    const mark = box.querySelector("mark.pdf-mark");
    if (!mark) return;
    scrolledFor.current = id;
    const top = mark.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    box.scrollTo({ top: Math.max(0, top - box.clientHeight / 2) });
  }, [target.token, page]);

  return (
    <section
      aria-label="Bản PDF"
      className={`flex min-w-0 flex-col bg-pdf-area ${fullscreen ? "fixed inset-0 z-50" : "h-full w-full"}`}
    >
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-cream/[0.08] px-4 text-[13px] text-cream-2">
        <div className="flex min-w-0 items-baseline gap-1.5">
          {target.section && <span className="min-w-0 truncate">{target.section} ·</span>}
          <b className="shrink-0 font-mono text-[12px] font-medium text-foreground tabular-nums">
            tr. {page}{numPages ? ` / ${numPages}` : ""}
          </b>
        </div>
        <div className="flex items-center gap-1">
          <button aria-label="Thu nhỏ" onClick={() => setScale((s) => Math.max(0.6, s - 0.15))} className={ICON_BTN}><Minus className="size-4" /></button>
          <button aria-label="Phóng to" onClick={() => setScale((s) => Math.min(2.5, s + 0.15))} className={ICON_BTN}><Plus className="size-4" /></button>
          {closable && <button aria-label="Đóng PDF" onClick={onClose} className={ICON_BTN}><X className="size-4" /></button>}
        </div>
      </div>

      {missed && (
        <p role="status" className="border-b border-border bg-card px-4 py-2 text-[13px] leading-relaxed text-muted-foreground">
          Không tìm thấy vị trí chính xác của đoạn trích trên trang này. Đoạn trích:{" "}
          <span className="font-serif italic">“{quoteText.slice(0, 220)}{quoteText.length > 220 ? "…" : ""}”</span>
        </p>
      )}

      <div ref={scroller} className="min-h-0 flex-1 overflow-auto p-4 md:p-7">
        {error ? (
          <p className="mt-10 text-center text-[14px] text-muted-foreground">{error}</p>
        ) : !url ? (
          <p className="mt-10 text-center text-[14px] text-faint">Đang mở PDF…</p>
        ) : (
          <Document
            file={url}
            onLoadSuccess={({ numPages: n }) => {
              setNumPages(n);
              setRetried(false); // tai duoc roi -> lan het han sau con 1 luot thu lai
            }}
            onLoadError={() => {
              // signed URL co the het han: lay lai dung 1 lan
              if (!retried) {
                setRetried(true);
                void loadUrl();
              } else setError("Không tải được PDF. Hãy thử lại sau.");
            }}
            loading={<p className="mt-10 text-center text-[14px] text-faint">Đang mở PDF…</p>}
            error={<p className="mt-10 text-center text-[14px] text-muted-foreground">Không tải được PDF.</p>}
            noData={<p className="mt-10 text-center text-[14px] text-muted-foreground">Không có dữ liệu PDF.</p>}
          >
            <Page
              key={`${page}-${target.token}`}
              pageNumber={page}
              width={width * scale}
              className={`page-in mx-auto w-fit rounded-[3px] shadow-[0_24px_48px_rgba(0,0,0,0.35)] ${missed ? "outline outline-2 outline-border-strong" : ""}`}
              loading={<p className="mt-10 text-center text-[14px] text-faint">Đang mở trang…</p>}
              error={<p className="mt-10 text-center text-[14px] text-muted-foreground">Không hiển thị được trang này.</p>}
              noData={<p className="mt-10 text-center text-[14px] text-muted-foreground">Không có trang này.</p>}
              onGetTextSuccess={onGetText}
              customTextRenderer={renderText}
              onRenderTextLayerSuccess={onTextLayerRendered}
            />
          </Document>
        )}
      </div>

      <div className="flex shrink-0 justify-between border-t border-cream/[0.08] px-2 py-1 font-mono text-[12px] text-faint">
        <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className={FOOT_BTN}>
          <ChevronLeft className="size-3.5" /> tr. {Math.max(1, page - 1)}
        </button>
        <button disabled={numPages > 0 && page >= numPages} onClick={() => setPage((p) => p + 1)} className={FOOT_BTN}>
          tr. {page + 1} <ChevronRight className="size-3.5" />
        </button>
      </div>
    </section>
  );
}
