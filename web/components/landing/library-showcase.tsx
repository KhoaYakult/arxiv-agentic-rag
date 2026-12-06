import { PaperCover } from "@/components/paper-cover";
import { getShowcase } from "@/lib/backend";
import { arxivYear, coverColor } from "@/lib/library";

// Ke bai that tren trang gioi thieu (server component, cache 1 gio trong getShowcase). Rong thi an ca khoi.
export async function LibraryShowcase() {
  const papers = await getShowcase();
  if (papers.length === 0) return null;
  return (
    <section aria-labelledby="showcase" className="mx-auto flex max-w-[1400px] flex-col gap-4 px-5 pb-20 md:px-16">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h2 id="showcase" className="font-literata text-[24px] font-medium md:text-[26px]">Đang có trong thư viện</h2>
        <span className="text-[14px] text-cream-3">Bài đã có thì ai cũng đọc và hỏi được</span>
      </div>
      <div>
        {/* Hang cover cuon ngang: cho focus de dung phim mui ten cuon duoc. */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="showcase"
          className="flex items-end gap-[18px] overflow-x-auto px-4 pt-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
        >
          {papers.map((p) => (
            <PaperCover key={p.arxiv_id} as="div" title={p.title} code={p.arxiv_id} year={arxivYear(p.arxiv_id)} color={coverColor(`arxiv-${p.arxiv_id}`)} />
          ))}
        </div>
        <div className="h-3.5 rounded-[2px] bg-plank shadow-[0_10px_18px_rgba(0,0,0,.35)]" />
      </div>
    </section>
  );
}
