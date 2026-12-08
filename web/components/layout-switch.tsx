"use client";

import { useRef } from "react";
import type { LayoutMode } from "@/lib/reading-layout";

const OPTIONS: { value: LayoutMode; label: string; hint: string }[] = [
  { value: "chat", label: "Chat", hint: "Chỉ khung chat" },
  { value: "both", label: "Cả hai", hint: "Chat và PDF cạnh nhau" },
  { value: "pdf", label: "PDF", hint: "Chỉ đọc PDF" },
];

// Cong tac bo cuc theo mau radiogroup: mui ten doi lua chon, chi lua chon dang chon nam trong thu tu Tab.
// Man hep (< 1024 px) khong du cho 2 cot nen bo "Ca hai".
export function LayoutSwitch({
  value, onChange, hasPdf, narrow,
  reserve = false,
}: {
  value: LayoutMode; onChange: (m: LayoutMode) => void; hasPdf: boolean; narrow: boolean;
  // true = danh sach bai chua tai xong: chi giu cho (cung kich thuoc, an, khong focus duoc) de header khong nhay khi co cong tac that.
  reserve?: boolean;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  if (!hasPdf && !reserve) return null;
  const options = narrow ? OPTIONS.filter((o) => o.value !== "both") : OPTIONS;
  const current = Math.max(0, options.findIndex((o) => o.value === value));

  function onKeyDown(e: React.KeyboardEvent, i: number) {
    let next = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (i + 1) % options.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (i - 1 + options.length) % options.length;
    if (next < 0) return;
    e.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  }

  if (reserve) {
    return (
      <div
        data-testid="layout-switch-placeholder"
        aria-hidden="true"
        inert
        className="invisible grid auto-cols-fr grid-flow-col rounded-[10px] border border-border p-[3px]"
      >
        {options.map((o) => (
          <button key={o.value} type="button" tabIndex={-1} className="min-h-11 min-w-14 rounded-[7px] px-3 text-[13px] md:min-h-[30px] md:min-w-16">
            {o.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label="Bố cục"
      className="relative grid auto-cols-fr grid-flow-col rounded-[10px] border border-border bg-cream/[0.06] p-[3px]"
    >
      {/* Vien truot: chi doi transform (220 ms), rong = 1/so lua chon cua vung trong */}
      <span
        aria-hidden="true"
        className="absolute bottom-[3px] left-[3px] top-[3px] rounded-[7px] bg-brass"
        style={{
          width: `calc((100% - 6px) / ${options.length})`,
          transform: `translateX(${current * 100}%)`,
          transition: "transform var(--t-short) var(--ease)",
        }}
      />
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={i === current ? 0 : -1}
          title={o.hint}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => onKeyDown(e, i)}
          className={`press relative z-10 min-h-11 min-w-14 rounded-[7px] px-3 text-[13px] md:min-h-[30px] md:min-w-16 ${
            o.value === value ? "text-library" : "text-cream-2 hover:text-cream"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
