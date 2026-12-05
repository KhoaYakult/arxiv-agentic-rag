import Link from "next/link";
import { GoogleSignIn } from "@/components/google-sign-in";
import { BRAND } from "@/lib/brand";

// Trang gioi thieu cong khai (nam ngoai nhom (app), khong co khung ung dung).
export default async function Landing({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
}) {
  const params = await searchParams;
  // ?next=a&next=b cho mang: lay gia tri dau, GoogleSignIn chi nhan chuoi.
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const next = first(params.next);
  const error = first(params.error);
  return (
    <main className="mx-auto flex min-h-dvh max-w-[760px] flex-col gap-10 px-6 py-16">
      <header className="flex flex-col gap-4">
        <h1 className="font-serif text-[40px] font-semibold leading-tight">{BRAND.name}</h1>
        <p className="text-[18px] text-muted-foreground">
          Hỏi đáp tiếng Việt với bài báo khoa học tiếng Anh. Mỗi câu trả lời có số trang, bấm vào là mở đúng đoạn trong PDF.
        </p>
        {error === "login" && <p role="alert" className="text-destructive">Đăng nhập chưa thành công. Hãy thử lại.</p>}
        <GoogleSignIn next={next} />
      </header>

      <section aria-labelledby="how" className="flex flex-col gap-4">
        <h2 id="how" className="text-[20px] font-semibold">Dùng thế nào</h2>
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-[16px]">
          <li>Thêm bài báo: nhập mã arXiv hoặc tải file PDF lên.</li>
          <li>Đặt câu hỏi bằng tiếng Việt hoặc tiếng Anh.</li>
          <li>Bấm số trang trong câu trả lời để mở PDF đúng chỗ, đoạn được trích tô vàng.</li>
        </ol>
      </section>

      <section aria-labelledby="sample" className="flex flex-col gap-3 rounded-[12px] border border-border bg-card p-5">
        <h2 id="sample" className="text-[14px] text-muted-foreground">Ví dụ với bài “Attention Is All You Need”</h2>
        <p className="font-medium">Transformer đạt bao nhiêu BLEU trên WMT 2014 Anh–Đức?</p>
        <p className="font-serif text-[17px] leading-relaxed">
          Bản lớn đạt 28.4 BLEU, cao hơn các mô hình tốt nhất trước đó hơn 2 điểm <span className="rounded bg-jade-soft px-1.5 text-[12px]">tr. 8</span>.
        </p>
      </section>

      <section aria-labelledby="free" className="flex flex-col gap-2 text-[15px] text-muted-foreground">
        <h2 id="free" className="text-[16px] font-semibold text-foreground">Miễn phí</h2>
        <p>Mỗi ngày bạn được hỏi 10 câu và thêm 1 bài mới. Bài đã có trong thư viện thì đọc thoải mái.</p>
        <Link href="/quyen-rieng-tu" className="underline underline-offset-4">Dữ liệu của bạn được xử lý thế nào</Link>
      </section>
    </main>
  );
}
