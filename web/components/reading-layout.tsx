"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_CHAT_WIDTH, KEY_STEP, KEY_STEP_BIG, MIN_CHAT, MIN_PDF, clampChatWidth, type LayoutMode,
} from "@/lib/reading-layout";

const CHAT_MAX_IN_CHAT_MODE = 780;

// Hai cot chat | PDF cua man doc, co thanh keo o giua (chi o che do "both", chi >= 1024 px: parent lo viec do).
// Chuyen che do chi animate flex-basis cua cot chat (ngoai le duy nhat cho phep) va opacity; luc keo thi tat transition.
export function ReadingLayout({
  mode, chatWidth, onChatWidth, chat, pdf, animate = true,
}: {
  mode: LayoutMode;
  chatWidth: number;
  onChatWidth: (w: number) => void;
  chat: React.ReactNode;
  pdf: React.ReactNode;
  // false = khong chuyen dong (lan ve dau, truoc khi doc xong bo cuc da luu): tranh hieu ung truot luc tai trang.
  animate?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [drag, setDrag] = useState(false);
  const [containerW, setContainerW] = useState(0);

  const measure = useCallback(() => box.current?.getBoundingClientRect().width ?? 0, []);

  // Do container luc mount va khi cua so doi kich thuoc. Chieu rong vuot gioi han chi bi ep KHI VE (effW):
  // gia tri luu giu nguyen (thu nho cua so roi phong to lai thi khong mat chieu rong da chon); chi thao tac cua nguoi dung moi goi onChatWidth.
  useEffect(() => {
    const sync = () => setContainerW(measure());
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [measure]);
  const effW = mode === "both" && containerW > 0 ? clampChatWidth(chatWidth, containerW) : chatWidth;

  function setFromPointer(clientX: number) {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || !(rect.width > 0)) return;
    onChatWidth(clampChatWidth(clientX - rect.left, rect.width));
  }

  function endDrag() {
    if (!dragging.current) return;
    dragging.current = false;
    setDrag(false);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const step = e.shiftKey ? KEY_STEP_BIG : KEY_STEP;
    const w = measure();
    if (!(w > 0)) return;
    if (e.key === "ArrowLeft") onChatWidth(clampChatWidth(effW - step, w));
    else if (e.key === "ArrowRight") onChatWidth(clampChatWidth(effW + step, w));
    else return;
    e.preventDefault();
  }

  const basis = mode === "both" ? `${effW}px` : mode === "chat" ? "100%" : "0px";
  const ease = "var(--ease)";
  const still = drag || !animate;
  const chatTransition = still ? "none" : `flex-basis var(--t-long) ${ease}, opacity var(--t-short) ${ease}`;
  const pdfTransition = still ? "none" : `opacity ${mode === "chat" ? "280ms" : "var(--t-short)"} ${ease}`;
  const valueMax = containerW > 0 ? containerW - MIN_PDF : undefined;

  return (
    <div ref={box} className="relative flex h-full min-h-0 min-w-0">
      <section
        data-testid="chat-column"
        aria-label="Hỏi đáp"
        aria-hidden={mode === "pdf" ? true : undefined}
        inert={mode === "pdf"}
        className="flex min-w-0 flex-col items-center overflow-hidden"
        style={{ flex: `0 0 ${basis}`, opacity: mode === "pdf" ? 0 : 1, transition: chatTransition }}
      >
        <div
          className="flex h-full min-h-0 w-full flex-col"
          style={{ maxWidth: mode === "chat" ? CHAT_MAX_IN_CHAT_MODE : undefined }}
        >
          {chat}
        </div>
      </section>

      {mode === "both" && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Kéo để đổi độ rộng khung chat và PDF"
          aria-valuemin={MIN_CHAT}
          aria-valuemax={valueMax}
          aria-valuenow={effW}
          tabIndex={0}
          data-dragging={drag ? "true" : undefined}
          onPointerDown={(e) => {
            dragging.current = true;
            setDrag(true);
            e.currentTarget.setPointerCapture(e.pointerId);
            e.preventDefault();
          }}
          onPointerMove={(e) => {
            if (dragging.current) setFromPointer(e.clientX);
          }}
          onPointerUp={(e) => {
            endDrag();
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
          }}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onDoubleClick={() => onChatWidth(DEFAULT_CHAT_WIDTH)}
          onKeyDown={onKeyDown}
          className="group relative z-[3] -mx-1.5 flex w-3 shrink-0 cursor-col-resize touch-none justify-center outline-none"
        >
          <span
            aria-hidden
            className={`h-full w-0.5 transition-[scale,background-color] duration-[var(--t-short)] ease-[var(--ease)] group-hover:scale-x-100 group-hover:bg-brass group-focus-visible:scale-x-100 group-focus-visible:bg-brass ${
              drag ? "scale-x-100 bg-brass" : "scale-x-50 bg-cream/10"
            }`}
          />
          <span
            aria-hidden
            className={`absolute left-1/2 top-1/2 -ml-[3px] -mt-[18px] h-9 w-1.5 rounded-[4px] transition-opacity duration-[var(--t-short)] ease-[var(--ease)] group-hover:opacity-100 group-focus-visible:opacity-100 ${
              drag ? "opacity-100" : "opacity-0"
            }`}
            style={{ background: "radial-gradient(circle, #d9b86c 1.2px, transparent 1.6px) 0 0/6px 7px" }}
          />
        </div>
      )}

      <div
        data-testid="pdf-column"
        aria-hidden={mode === "chat" ? true : undefined}
        inert={mode === "chat"}
        className="min-w-0 overflow-hidden bg-pdf-area"
        style={{ flex: "1 1 0", opacity: mode === "chat" ? 0 : 1, transition: pdfTransition }}
      >
        {pdf}
      </div>
    </div>
  );
}
