import Link from "next/link";
import { Suspense } from "react";
import { GoogleSignIn } from "@/components/google-sign-in";
import { LandingDemo } from "@/components/landing/landing-demo";
import { LibraryShowcase } from "@/components/landing/library-showcase";
import { BRAND } from "@/lib/brand";

const STEPS = [
  { title: "Thêm bài báo", text: "Dán mã arXiv hoặc tải file PDF lên. Bài đã có trong thư viện thì mở luôn." },
  { title: "Hỏi bằng tiếng Việt", text: "Hỏi như nói chuyện. Câu trả lời chỉ dựa vào nội dung bài, bài không nói thì app nói không biết." },
  { title: "Bấm số trang để kiểm", text: "PDF mở cạnh câu trả lời, đúng trang, câu được trích tô vàng." },
] as const;

const NAV_LINK = "items-center whitespace-nowrap min-h-11 text-cream-3 hover:text-cream md:min-h-6";

// Trang gioi thieu cong khai (nam ngoai nhom (app), khong co khung ung dung).
// `theme-library` dat o wrapper ngoai cung: no la CSS khong thuoc layer nen mau/font tren CUNG phan tu se thua no.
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
    <div className="theme-library min-h-dvh">
      <div className="text-[15px] leading-normal">
        <header className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 px-5 py-[22px] md:px-16">
          {/* Ten dai: tren dien thoai cho xuong dong thay vi day nut Dang nhap ra ngoai man hinh */}
          <span className="min-w-0 font-literata text-[18px] font-semibold leading-tight sm:whitespace-nowrap sm:text-[22px]">{BRAND.name}</span>
          <nav aria-label="Chính" className="flex shrink-0 items-center gap-2.5 text-[13px] sm:gap-7 sm:text-[14px]">
            <a href="#how" className={`hidden sm:inline-flex ${NAV_LINK}`}>Cách dùng</a>
            {/* Duoi 640px: link nay da co o chan trang */}
            <Link href="/quyen-rieng-tu" className={`hidden sm:inline-flex ${NAV_LINK}`}>Quyền riêng tư</Link>
            <GoogleSignIn next={next} variant="outline" label="Đăng nhập" />
          </nav>
        </header>

        <main>
          <section className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-14 px-5 py-12 md:px-16 md:pb-[88px] md:pt-16">
            <div className="rise flex max-w-[560px] flex-[1_1_460px] flex-col gap-6">
              <span className="text-[13px] uppercase tracking-[.08em] text-brass">Cho người đọc bài báo khoa học</span>
              <h1 className="font-literata text-[40px] font-medium leading-[1.06] tracking-[-.01em] md:text-[60px]">
                Đọc bài báo tiếng Anh.<br />
                <span className="italic text-brass">Hỏi bằng tiếng Việt.</span>
              </h1>
              <p className="text-[17px] leading-relaxed text-cream-2 md:text-[18px]">
                Mỗi câu trả lời ghi số trang. Bấm vào là PDF mở đúng chỗ, câu được trích đã tô vàng sẵn.
              </p>
              {error === "login" && <p role="alert" className="text-[#f0a39a]">Đăng nhập chưa thành công. Hãy thử lại.</p>}
              <div className="flex flex-wrap items-center gap-[18px] pt-2">
                <GoogleSignIn next={next} variant="primary" />
                <span className="text-[14px] text-cream-3">Miễn phí · 5 câu hỏi mỗi ngày</span>
              </div>
            </div>
            <div className="flex-[1_1_560px]">
              <LandingDemo />
            </div>
          </section>

          <Suspense fallback={null}>
            <LibraryShowcase />
          </Suspense>

          <section id="how" className="border-y border-[rgba(239,230,210,.08)] bg-band">
            <div className="mx-auto flex max-w-[1400px] flex-col gap-9 px-5 py-14 md:px-16 md:py-[72px]">
              <h2 className="font-literata text-[28px] font-medium md:text-[32px]">Cách hoạt động:</h2>
              <div className="flex flex-wrap gap-7">
                {STEPS.map((s, i) => (
                  <div key={s.title} className="flex flex-[1_1_280px] flex-col gap-3 rounded-xl bg-panel p-[26px]">
                    <span className="flex size-10 items-center justify-center rounded-full border border-brass font-literata text-[18px] text-brass">
                      {i + 1}
                    </span>
                    <span className="text-[18px] font-semibold">{s.title}</span>
                    <span className="leading-relaxed text-cream-2">{s.text}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-8 px-5 pb-14 pt-16 md:px-16 md:pt-20">
            <div className="flex max-w-[640px] flex-col gap-2.5">
              <h2 className="font-literata text-[28px] font-medium md:text-[32px]">Bạn có thể:</h2>
              <span className="text-[16px] text-cream-2">Mỗi ngày 5 câu hỏi và thêm 1 bài mới. Đọc bài có sẵn thì không giới hạn. Muốn hỏi nhiều hơn, bạn gắn khoá Groq miễn phí của mình.</span>
            </div>
            <GoogleSignIn next={next} variant="primary" />
          </section>
        </main>

        <footer className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-6 gap-y-1 border-t border-[rgba(239,230,210,.08)] px-5 pb-10 pt-6 text-[13px] text-cream-3 md:px-16">
          <span>{BRAND.name}</span>
          <Link href="/quyen-rieng-tu" className="inline-flex min-h-11 items-center text-cream-3 underline-offset-4 hover:text-cream hover:underline md:min-h-6">
            Dữ liệu của bạn được xử lý thế nào
          </Link>
        </footer>
      </div>
    </div>
  );
}
