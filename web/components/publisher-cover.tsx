import { CoverArt } from "@/components/cover-art";

// Bia bai bao kieu nha xuat ban: hoa van o tren (~55%), ben duoi la tam nhan kem co tieu de + ma bai.
// Khong bam duoc (the div): trang gioi thieu chi de ngam, /thu-vien dung dong danh sach rieng.
export function PublisherCover({ paperId, title, code }: { paperId: string; title: string; code: string }) {
  return (
    <div className="flex h-[200px] w-[140px] shrink-0 flex-col overflow-hidden rounded-[4px] shadow-[0_14px_28px_rgba(0,0,0,.4)] md:h-[252px] md:w-[176px]">
      <CoverArt paperId={paperId} className="h-[55%] w-full shrink-0 rounded-none shadow-none" />
      <div className="flex min-h-0 flex-1 flex-col justify-between gap-1 bg-[#efe6d2] px-3 py-2.5 text-[#1b2a22]">
        {/* wrap-anywhere: ten file dai khong dau cach van xuong dong, khong bi cat ngang. */}
        <span className="line-clamp-3 font-literata text-[13px] font-medium leading-[1.3] wrap-anywhere md:text-[14px]">{title}</span>
        <span className="font-mono text-[11px] text-[#6b6150]">{code}</span>
      </div>
    </div>
  );
}
