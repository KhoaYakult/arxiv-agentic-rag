"use client";

import { useState } from "react";
import { CategoryTabs } from "@/components/category-tabs";
import { PaperRow } from "@/components/paper-row";
import { categoryTabs, tabMatches } from "@/lib/library";
import type { Paper } from "@/lib/types";

export function PaperIndex({ papers }: { papers: Paper[] }) {
  const [tab, setTab] = useState("all");
  // Nhieu dong mo cung luc; khoa = paper_id.
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const tabs = categoryTabs(papers);
  // Tab dang chon bien mat (bai cuoi cua the loai bi xoa) -> ve "Tất cả", dat lai ca state (render-phase)
  // de the loai do quay lai sau nay khong tu dong duoc chon lai.
  const stillThere = tabs.some((t) => t.key === tab);
  if (!stillThere && tab !== "all") setTab("all");
  const active = stillThere ? tab : "all";
  const visible = papers.filter((p) => tabMatches(p, active, tabs));
  return (
    <div className="flex flex-col gap-2">
      <CategoryTabs tabs={tabs} value={active} onChange={setTab} />
      <ol className="m-0 list-none p-0">
        {visible.map((p, i) => (
          <PaperRow
            key={p.paper_id}
            paper={p}
            index={i}
            open={!!open[p.paper_id]}
            onToggle={() => setOpen((o) => ({ ...o, [p.paper_id]: !o[p.paper_id] }))}
          />
        ))}
      </ol>
    </div>
  );
}
