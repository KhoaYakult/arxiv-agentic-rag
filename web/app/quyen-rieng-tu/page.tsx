import Link from "next/link";

export const metadata = { title: "Quyền riêng tư" };

// Trang cong khai: noi ro du lieu nao duoc luu va gui di dau.
export default function Privacy() {
  return (
    <main className="mx-auto flex max-w-[720px] flex-col gap-6 px-6 py-16 text-[16px] leading-relaxed">
      <h1 className="font-serif text-[32px] font-semibold">Quyền riêng tư</h1>
      <section className="flex flex-col gap-2">
        <h2 className="text-[18px] font-semibold">Chúng tôi lưu gì</h2>
        <ul className="list-disc pl-5">
          <li>Email, tên và ảnh đại diện từ tài khoản Google của bạn.</li>
          <li>Các cuộc trò chuyện của bạn với từng bài báo (chỉ bạn xem được).</li>
          <li>Số lượt hỏi và thêm bài mỗi ngày, để tính hạn mức miễn phí.</li>
          <li>Khoá Groq của bạn, nếu bạn gắn. Khoá được mã hoá trước khi lưu, chỉ dùng để trả lời câu hỏi của chính bạn, và không hiện lại cho ai (trang web chỉ thấy 4 ký tự cuối). Bạn xoá được bất cứ lúc nào trong menu tài khoản, mục “Khoá Groq của tôi”.</li>
          <li>Bài báo bạn thêm vào sẽ nằm trong thư viện chung, ai đăng nhập cũng đọc được.</li>
          <li>Chỉ tên bài và mã arXiv của bài nhập từ arXiv được hiện trên trang giới thiệu công khai; bài tải lên bằng PDF thì không bao giờ hiện ở đó.</li>
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-[18px] font-semibold">Dữ liệu được gửi đi đâu</h2>
        <ul className="list-disc pl-5">
          <li><strong>Groq</strong> viết câu trả lời và chấm đoạn văn. Groq mặc định không lưu nội dung câu hỏi. Nếu bạn gắn khoá riêng, câu hỏi được gửi bằng tài khoản Groq của bạn.</li>
          <li><strong>Google Gemini</strong> (gói miễn phí) nhận nội dung chữ của bài báo bạn thêm vào để tạo dữ liệu tìm kiếm, và làm dự phòng khi Groq bận. Google có thể dùng dữ liệu gói miễn phí để cải thiện sản phẩm.</li>
          <li><strong>Cohere</strong> nhận câu hỏi và các đoạn văn tìm được để sắp xếp lại đoạn nào liên quan nhất. Khi Cohere bận hoặc hết lượt, <strong>Jina AI</strong> làm việc này thay.</li>
          <li>Dữ liệu được lưu trên <strong>Supabase</strong> (Postgres) và <strong>Vercel</strong>.</li>
          <li><strong>Sentry</strong> nhận báo cáo khi trang web hoặc máy chủ gặp lỗi: loại lỗi, lời báo lỗi (đã che bớt), vị trí trong mã nguồn, mã số nội bộ của tài khoản, và có thể cả mã arXiv của bài bạn đang đọc. Không gồm email, câu hỏi hay câu trả lời. Khi trang web bị lỗi, trình duyệt của bạn gửi báo cáo thẳng đến Sentry, nên máy chủ của Sentry thấy địa chỉ IP và loại trình duyệt của bạn; chúng tôi đã tắt việc lưu địa chỉ IP.</li>
        </ul>
        <p>Đừng hỏi hay tải lên thông tin cá nhân nhạy cảm.</p>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-[18px] font-semibold">Xoá tài khoản</h2>
        <p>Trong menu tài khoản, chọn “Xoá tài khoản của tôi”. Cuộc trò chuyện, khoá Groq đã gắn và tài khoản của bạn bị xoá ngay. Bài báo bạn đã thêm vẫn ở lại thư viện chung nhưng không còn ghi tên bạn. Số lượt đã dùng trong ngày vẫn được giữ lại, kèm một mã băm của email (không đọc ngược ra email được), để đăng ký lại không được cấp thêm lượt trong ngày đó. Mã băm này được xoá trong vòng 2 ngày; sau đó chỉ còn số đếm ẩn danh.</p>
      </section>
      <Link href="/" className="underline underline-offset-4">Về trang chủ</Link>
    </main>
  );
}
