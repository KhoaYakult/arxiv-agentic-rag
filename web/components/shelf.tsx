"use client";

import { PaperCover } from "@/components/paper-cover";
import { arxivYear, coverColor, coverLabel, splitShelf } from "@/lib/library";
import type { Paper } from "@/lib/types";
import { useIsMobile } from "@/lib/use-is-mobile";

// Hai tang ke: moi tang 1 hang bia xep ngang, duoi la tam van go. Chon bia = onSelect.
export function Shelf({ papers, selectedId, onSelect }: { papers: Paper[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const mobile = useIsMobile();
  const tiers = splitShelf(papers).filter((t) => t.length > 0);
  return (
    <div className="flex min-w-0 flex-col gap-9">
      {tiers.map((tier, i) => (
        <div key={i}>
          <ul role="list" className="flex items-end gap-[18px] overflow-x-auto px-4 pb-1 pt-5">
            {tier.map((p) => (
              <li key={p.paper_id} className="shrink-0">
                <PaperCover
                  as="button"
                  size={mobile ? "sm" : "md"}
                  title={p.title}
                  code={coverLabel(p)}
                  year={arxivYear(p.arxiv_id)}
                  color={coverColor(p.paper_id)}
                  selected={p.paper_id === selectedId}
                  onClick={() => onSelect(p.paper_id)}
                />
              </li>
            ))}
          </ul>
          <div aria-hidden className="h-3.5 rounded-[2px] bg-plank shadow-[0_10px_18px_rgba(0,0,0,.35)]" />
        </div>
      ))}
    </div>
  );
}
