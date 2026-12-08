"use client";

import { useState } from "react";

// Vi du tuong tac o trang gioi thieu: bam chip "tr. 8" de bat/tat to vang tren trang PDF gia.
const BAR = "h-[7px] rounded-[3px] bg-paper-line";

export function LandingDemo() {
  const [on, setOn] = useState(true);
  return (
    <div
      aria-label="Ví dụ câu trả lời"
      className="flex flex-col overflow-hidden rounded-2xl bg-panel shadow-[0_30px_60px_rgba(0,0,0,.4),0_0_0_1px_rgba(239,230,210,.08)] sm:flex-row"
    >
      <div className="flex flex-1 basis-1/2 flex-col gap-4 p-[26px]">
        <span className="text-[12px] text-cream-3">Attention Is All You Need</span>
        <div className="max-w-[85%] self-end rounded-[12px_12px_2px_12px] bg-[#2a4637] px-3.5 py-2.5 text-[14px]">
          Transformer đạt bao nhiêu BLEU trên WMT 2014 Anh–Đức?
        </div>
        <p className="font-literata text-[16px] leading-[1.65]">
          Bản lớn đạt <strong className="font-semibold">28.4 BLEU</strong>, cao hơn các mô hình tốt nhất trước đó hơn 2 điểm{" "}
          <button
            type="button"
            aria-pressed={on}
            onClick={() => setOn(!on)}
            className={`ml-1 inline-flex min-h-11 items-center rounded-md px-2 align-baseline font-vn text-[12px] font-medium transition-colors md:min-h-[22px] ${
              on ? "bg-brass text-library" : "bg-[#2f4c3c] text-[#e8d9ae]"
            }`}
          >
            tr. 8
          </button>
        </p>
        <span className="text-[12px] text-cream-3">
          {on ? "Bấm lại chip để tắt tô vàng" : 'Bấm chip "tr. 8" để mở đúng đoạn'}
        </span>
      </div>
      <div className="flex flex-1 basis-1/2 flex-col gap-[9px] bg-paper px-6 py-[26px] font-literata text-[12.5px] leading-[1.55] text-[#2a2620]">
        <span className="font-mono text-[10px] text-[#6b6150]">Trang 8</span>
        <span className="text-[13px] font-semibold">6.1 Machine Translation</span>
        <span className={`${BAR} w-full`} />
        <span className={`${BAR} w-[94%]`} />
        <span className={`${BAR} w-[97%]`} />
        <span
          data-testid="demo-highlight"
          data-on={on}
          className={`rounded-[3px] px-1 py-0.5 text-[13px] transition-[background,box-shadow] duration-300 ${
            on ? "bg-[rgba(243,203,84,.65)] shadow-[0_0_0_3px_rgba(243,203,84,.35)]" : ""
          }`}
        >
          … establishing a new state-of-the-art BLEU score of 28.4.
        </span>
        <span className={`${BAR} w-[90%]`} />
        <span className={`${BAR} w-[98%]`} />
        <span className={`${BAR} w-[72%]`} />
        <span className="mt-2 h-[60px] rounded border border-[#cfc4ac] bg-[repeating-linear-gradient(0deg,transparent_0_11px,#ddd3be_11px_12px)]" />
      </div>
    </div>
  );
}
