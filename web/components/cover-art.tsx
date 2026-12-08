import { cn } from "@/lib/utils";
import { coverArt } from "@/lib/library";

// Hoa van bia sach: chi la trang tri (mau + hoa van sinh tu paper_id, xem coverArt).
export function CoverArt({ paperId, className }: { paperId: string; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded-[4px] shadow-[0_14px_28px_rgba(0,0,0,.4)]", className)}
      style={{ background: coverArt(paperId) }}
    />
  );
}
