"use client";

import { SquarePen } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

const TIP = "Bắt đầu cuộc trò chuyện mới về bài này. Cuộc cũ vẫn được lưu.";
const HOVER_DELAY_MS = 800;

// Tooltip hien sau 800 ms re chuot (tranh nhay khi lia qua), hien ngay khi focus ban phim; Escape tat.
export function NewChatButton({ onClick }: { onClick: () => void }) {
  const tipId = useId();
  const [visible, setVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => {
        clear();
        timer.current = setTimeout(() => setVisible(true), HOVER_DELAY_MS);
      }}
      onMouseLeave={() => {
        clear();
        setVisible(false);
      }}
    >
      <button
        type="button"
        onClick={onClick}
        aria-label="Cuộc trò chuyện mới"
        aria-describedby={tipId}
        onFocus={() => {
          clear();
          setVisible(true);
        }}
        onBlur={() => setVisible(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setVisible(false);
        }}
        className="press inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-[10px] border border-brass/35 bg-brass/[0.08] px-2.5 text-[13px] text-[#e8d9ae] hover:border-brass/60 hover:bg-brass/[0.16] md:min-h-9 md:px-3"
      >
        <SquarePen className="size-4" aria-hidden />
        <span className="hidden sm:inline">Trò chuyện mới</span>
      </button>
      <span
        id={tipId}
        role="tooltip"
        className="pointer-events-none absolute right-0 top-[calc(100%+8px)] z-20 w-[220px] rounded-[8px] bg-cream px-2.5 py-2 text-[12.5px] leading-[1.45] text-[#2a2620] shadow-[0_10px_24px_rgba(0,0,0,0.35)]"
        style={{
          opacity: visible ? 1 : 0,
          transform: visible ? "none" : "translateY(-4px)",
          transition: "opacity var(--t-short) var(--ease), transform var(--t-short) var(--ease)",
        }}
      >
        {TIP}
      </span>
    </span>
  );
}
