"use client";

import type { CategoryTab } from "@/lib/library";

// Tab loc theo the loai: gach chan truot ra bang scaleX (chi transform), khong doi layout.
export function CategoryTabs({
  tabs,
  value,
  onChange,
}: {
  tabs: CategoryTab[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <nav aria-label="Chủ đề" className="flex gap-6 overflow-x-auto border-b border-[rgba(239,230,210,.12)] md:gap-[26px]">
      {tabs.map((t) => {
        const active = t.key === value;
        return (
          <button
            key={t.key}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(t.key)}
            className={`relative min-h-11 shrink-0 whitespace-nowrap text-[14.5px] transition-colors duration-(--t-short) ease-(--ease) hover:text-cream focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass md:h-[42px] md:min-h-0 ${active ? "text-cream" : "text-cream-3"}`}
          >
            {t.label} <span className="tabular-nums text-faint-2">{t.count}</span>
            <span
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-brass transition-transform duration-(--t-short) ease-(--ease)"
              style={{ transform: `scaleX(${active ? 1 : 0})` }}
            />
          </button>
        );
      })}
    </nav>
  );
}
