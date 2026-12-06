// web/components/paper-cover.tsx - 1 bia bai bao (chu doc ngang). div o trang gioi thieu, button o /thu-vien.
import { cn } from "@/lib/utils";

type Props = {
  title: string;
  code: string;
  year?: number | null;
  color: string;
  as: "div" | "button";
  selected?: boolean;
  onClick?: () => void;
  size?: "md" | "sm";
};

export function PaperCover({ title, code, year, color, as, selected = false, onClick, size = "md" }: Props) {
  const className = cn(
    "flex shrink-0 flex-col gap-2.5 rounded-[2px_6px_6px_2px] py-3.5 pl-5 pr-3.5 text-left text-[#f1e7d0]",
    "shadow-[inset_6px_0_0_rgba(0,0,0,.2),0_8px_14px_rgba(0,0,0,.3)] transition-transform duration-200 ease-[cubic-bezier(.32,.72,0,1)]",
    size === "md" ? "h-[200px] w-[140px] md:h-[212px] md:w-[148px]" : "h-[172px] w-[120px]",
    as === "button" && "cursor-pointer hover:-translate-y-1.5 focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-brass",
    selected && "-translate-y-3.5 outline-2 outline-offset-[3px] outline-brass hover:-translate-y-3.5",
  );
  const body = (
    <>
      <span className="font-mono text-[11px] opacity-80">{code}</span>
      <span
        className={cn(
          // wrap-anywhere: ten file dai khong co dau cach (LAB2_MANUAL_Zephyr_...) van xuong dong, khong bi cat ngang.
          "shrink-0 font-literata text-[15px] font-medium leading-[1.3] wrap-anywhere",
          // Bia nho con ~95 px cho tieu de (4 dong x 19.5 px); 6 dong se bi cat giua dong.
          size === "sm" ? "line-clamp-4" : "line-clamp-6",
        )}
      >
        {title}
      </span>
      {year ? <span className="mt-auto text-[12px] opacity-85">{year}</span> : null}
    </>
  );
  if (as === "button") {
    return (
      <button type="button" aria-pressed={selected} onClick={onClick} className={className} style={{ background: color }}>
        {body}
      </button>
    );
  }
  return <div className={className} style={{ background: color }}>{body}</div>;
}
