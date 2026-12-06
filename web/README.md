# Giao diện web (Next.js)

Giao diện đọc bài báo cho ArXiv Agentic RAG: thư viện bài, hội thoại hỏi đáp có trích dẫn, và khung xem PDF gốc với đoạn trích được tô sáng khi bấm vào số trang. Đây là bản thay thế cho giao diện Streamlit trước đây.

Tên sản phẩm là **Paper Library** (chốt 2026-12-05), nằm duy nhất ở `web/lib/brand.ts`; code đọc `BRAND`, không viết tên ở chỗ khác.

Công nghệ: Next.js 16.4 (App Router, `proxy.ts`), React 19, Tailwind 4, shadcn/ui (Radix), react-pdf 11, react-markdown.

## 1. Tổng quan

Đăng nhập bằng Google qua Supabase Auth. Trình duyệt giữ cookie phiên của Supabase (do `@supabase/ssr` ghi và `proxy.ts` làm mới); server Next.js gửi access token đó lên API dạng `Authorization: Bearer`.

```
Trình duyệt
   │  (cookie phiên Supabase)
   ▼
web/  Next.js 16 · App Router · TypeScript      ← project Vercel riêng, Root Directory = web/
   ├─ trang: / (giới thiệu + đăng nhập), /thu-vien (thư viện), /p/[paperId] (hội thoại + PDF)
   ├─ proxy.ts: chặn mọi trang và /api/* khi chưa đăng nhập
   │     (trừ /, /quyen-rieng-tu, /auth/callback, file tĩnh)
   └─ /api/* route handlers: kiểm tra phiên → gắn X-API-Key + Bearer token → gọi FastAPI
   │
   │  HTTPS + X-API-Key (chỉ server Next.js biết API_BASE và APP_API_KEY)
   ▼
FastAPI trên Vercel (project API hiện có)
   ├─ kiểm Bearer token bằng JWKS của Supabase Auth, trừ quota theo ngày
   ├─ Supabase Postgres (papers, sections, chunks, checkpoints, users, threads, chat_messages, usage_events)
   └─ Supabase Storage, bucket "papers" (private)

PDF: trình duyệt ──GET signed URL (1 giờ)──▶ Supabase Storage
     (không đi qua Vercel, vì Vercel cắt phản hồi lớn hơn 4.5 MB)
```

**Vì sao API key không bao giờ tới trình duyệt:** trình duyệt chỉ nói chuyện với `/api/*` của chính app Next.js. Chỉ code chạy trên server (route handlers và `proxy.ts`) đọc `API_BASE` và `APP_API_KEY`; `web/lib/backend.ts` import `"server-only"` nên build sẽ lỗi nếu ai lỡ import nó vào code client. Thứ duy nhất trình duyệt nhận từ Supabase là signed URL tạm thời (hết hạn sau 1 giờ) cho đúng một file PDF.

### Các trang

| Trang | Ai vào được | Nội dung |
|---|---|---|
| `/` | Mọi người | Trang giới thiệu (mockup L1): tiêu đề "Đọc bài báo tiếng Anh. Hỏi bằng tiếng Việt.", demo sống (bấm chip "tr. 8" thì PDF tô sáng đoạn trích), mục "Đang có trong thư viện" (tối đa 8 bài arXiv thật, chỉ tên bài và mã arXiv, lấy từ `GET /library/showcase`, cache 1 giờ, tải trong `Suspense` nên API ngủ đông không làm trang đứng), "Cách hoạt động", nút đăng nhập Google, link quyền riêng tư |
| `/thu-vien` | Đã đăng nhập | Thư viện (mockup E2), **không có sidebar**: thanh trên (tên app, nút "Thêm bài báo", menu tài khoản), hai tầng bìa bài (màu cố định theo bài, mã arXiv hoặc "PDF", năm) và khung tóm tắt bên cạnh (tên bài, tác giả, số trang (khi biết), abstract từ `GET /papers/{id}/summary`, nút "Hỏi bài này" và "Mở trên arXiv") |
| `/p/[paperId]` | Đã đăng nhập | Hội thoại + khung PDF, vẫn có sidebar và giao diện cũ |
| `/quyen-rieng-tu` | Mọi người | Trang quyền riêng tư |

Giao diện xanh đậm kiểu thư viện (nền #15291f, vàng đồng #d9b86c, kem #efe6d2; font Literata cho tiêu đề và Be Vietnam Pro cho chữ thường) chỉ áp cho `/` và `/thu-vien` qua lớp `.theme-library`; `/p/[paperId]` giữ giao diện cũ. Font nạp bằng `next/font/google` (biến `--nf-literata`, `--nf-be-vietnam`).

## 2. Chạy local

Cần Node.js 22 trở lên (khai báo trong `engines`; kiểm tra bằng `node -v`) và API đang chạy. Cài dependency một lần:

```bash
cd web && npm ci
```

```bash
# Terminal 1: API (từ thư mục gốc repo)
make run

# Terminal 2: web
cp web/.env.example web/.env.local
```

Điền `web/.env.local`:

| Biến | Giá trị |
| --- | --- |
| `API_BASE` | `http://127.0.0.1:8000` (không cần `/api/v1`) |
| `APP_API_KEY` | Giống `APP_API_KEY` của API (bỏ trống nếu API local không yêu cầu; API production luôn yêu cầu, xem phần Deploy) |
| `NEXT_PUBLIC_SUPABASE_URL` | URL project Supabase (công khai) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Khoá anon của Supabase (công khai; không bao giờ đặt service-role key ở web) |

Sau đó chạy `make web-dev` (tương đương `cd web && npm run dev`) và mở `http://localhost:3000`.

Muốn xem khung PDF ở local, API cần thêm `SUPABASE_URL` và `SUPABASE_SERVICE_ROLE_KEY` (xem phần Deploy). Thiếu hai biến này thì API vẫn chạy bình thường, chỉ là bài mới không lưu PDF (`has_pdf=false`) và nút "Mở PDF" bị ẩn.

Các script trong `web/package.json`: `dev`, `build`, `start`, `lint`, `typecheck`, `test`, `e2e`.

## 3. Test

```bash
make web-test            # lint + typecheck + Vitest (cd web && npm run lint && npm run typecheck && npm test)
cd web && npm run e2e    # Playwright
```

Cần chạy `npm ci` trước (như trên). Bộ e2e chạy trên **mock backend** (`web/e2e/mock-backend.mjs`, cổng 8799) nên không gọi API thật, không tốn quota Gemini/Groq/Cohere và không đụng vào dữ liệu Supabase. Playwright tự chạy `next build` rồi `next start` ở cổng 3100 (nên lần đầu khá lâu); lần đầu cũng cần `npx playwright install chromium`.

## 4. Deploy

> **Chạy `db/migrations/2026-12-04_accounts.sql` trên Supabase TRƯỚC khi push/deploy phiên bản API này** (và `2026-10-25_has_pdf.sql` nếu chưa chạy). Push `main` sẽ tự deploy API; chưa migrate thì upload, nhập arXiv và hỏi đáp đều lỗi 500 vì API đọc/ghi `papers.uploaded_by` và các bảng tài khoản.

Thứ tự quan trọng: làm Google và Supabase trước, rồi migration, rồi API và web.

Bản có trang giới thiệu và thư viện kiểu mới (Paper Library) **không thêm biến môi trường và không thêm migration** so với danh sách dưới đây. Sau khi deploy, mở `/` và kiểm tra mục "Đang có trong thư viện" hiện bài (kết quả được cache 1 giờ, nên bài mới nhập có thể chậm tới 1 giờ mới hiện).

**a. Google Cloud Console**

1. APIs & Services → OAuth consent screen: loại **External**, điền tên app và email hỗ trợ, giữ scope mặc định (email, profile, openid) → **Publish app**. Không Publish thì chỉ vài tài khoản thử mới đăng nhập được.
2. Credentials → Create credentials → OAuth client ID (Web application). Authorized redirect URI = `https://<project-ref>.supabase.co/auth/v1/callback`. Copy Client ID và Client secret.

**b. Supabase**

1. Authentication → Providers → Google: dán Client ID/Secret và bật. **Chỉ Google**: tắt **Email** và tắt **Anonymous sign-ins** (API từ chối mọi vé không có `app_metadata.provider = google`, vì quyền admin xét theo email).
2. Authentication → URL Configuration: Site URL = địa chỉ web thật (ví dụ `https://paper-research-web.vercel.app`); thêm vào Redirect URLs: `<địa chỉ web>/auth/callback` và `http://localhost:3000/auth/callback`.
3. Project Settings → JWT Keys: phải đang dùng khoá ký **bất đối xứng** (ECC hoặc RSA). Nếu còn "Legacy JWT secret" thì tạo khoá mới và chuyển sang; API kiểm vé bằng JWKS công khai, không giữ bí mật nào.
4. Storage → bucket `papers` ở chế độ **Private** (nếu chưa có) và `db/migrations/2026-10-25_has_pdf.sql` đã chạy.
5. SQL Editor → chạy `db/migrations/2026-12-04_accounts.sql` (chạy lại nhiều lần không lỗi).
6. Kiểm Row Level Security đã bật cho mọi bảng. Khoá anon giờ lộ ra trình duyệt, nên bảng nào chưa bật RLS thì Supabase Data API cho đọc:

   ```sql
   SELECT relname FROM pg_class
   WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','p') AND NOT relrowsecurity;
   ```

   Kết quả phải là **không có dòng nào**. Các bảng `checkpoint*` do LangGraph tạo ở lần `/ask` đầu tiên: sau khi API đã chạy một lần, hãy chạy lại khối `DO $$ ... $$` ở cuối file migration.
7. Project Settings → API: copy `Project URL`, khoá `anon` và khoá `service_role`.

> **Cảnh báo:** khóa `service_role` có toàn quyền với database, Storage và Auth. Chỉ đặt nó trong project Vercel của **API**. Không bao giờ đưa vào project web, vào biến `NEXT_PUBLIC_*`, hay vào bất cứ thứ gì trình duyệt thấy.

**c. Vercel, project API (đã có)**

Thêm các biến sau rồi **Redeploy**:

| Biến | Giá trị |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Project URL và khoá `service_role` (lưu PDF, xoá user khi "Xoá tài khoản", và URL để lấy JWKS). `STORAGE_BUCKET` mặc định `papers` |
| `ADMIN_EMAILS` | Email admin, cách nhau bằng dấu phẩy, không phân biệt hoa thường. Admin xoá được mọi bài và không bị giới hạn theo người (lượt vẫn tính vào trần chung). **Không ghi email thật vào repo**, chỉ đặt ở Vercel |
| `FREE_ASKS_PER_DAY` | Mặc định 10 câu hỏi / người / ngày |
| `FREE_INGESTS_PER_DAY` | Mặc định 1 bài mới / người / ngày |
| `GLOBAL_ASKS_PER_DAY` | Mặc định 40: trần chung, vì quota Groq/Gemini miễn phí dùng chung cho mọi người |
| `GLOBAL_INGESTS_PER_DAY` | Mặc định 5 |
| `ALLOW_NEW_USERS` | Mặc định `true`; `false` = tạm ngừng nhận tài khoản mới |

Ngày tính theo giờ Việt Nam (UTC+7), reset lúc 0 giờ. Khoá một tài khoản: SQL Editor → `UPDATE users SET blocked = true WHERE email = '...';`.

**d. Vercel, project web**

1. (Lần đầu) Add New → Project → chọn cùng repo GitHub, đặt **Root Directory = `web`**, framework Next.js.
2. Thêm biến môi trường:
   - `API_BASE`: URL của project API, không có `/api/v1`.
   - `APP_API_KEY`: cùng giá trị với `APP_API_KEY` của API. API production bắt buộc có `APP_API_KEY`.
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Supabase → Project Settings → API (công khai, được phép lộ).
3. Deploy. Web gọi API từ server nên không cần thêm gì vào `ALLOWED_ORIGINS` của API.

**e. Kiểm tra bằng tay**

1. Đăng nhập bằng 2 tài khoản Google khác nhau: A không thấy cuộc trò chuyện của B; cả hai thấy cùng thư viện.
2. Menu tài khoản hiện "Còn N/10 câu hôm nay" và số này giảm sau mỗi câu hỏi; mở lại trên máy khác thì lịch sử chat vẫn còn.
3. Nhập bài `1706.03762` (Attention Is All You Need) bằng ô nhập arXiv, đợi `ready`, đặt một câu hỏi, bấm chip `tr. N` và kiểm tra khung PDF mở đúng trang với đoạn trích được tô sáng.
4. Đăng xuất; rồi dùng một tài khoản thử bấm "Xoá tài khoản của tôi".

- **Bài đã index từ trước không có PDF lưu sẵn** (`has_pdf=false`), và nhập lại cùng bài sẽ trả về đúng bài `ready` cũ. Muốn thử khung PDF, hãy xóa bài cũ (chỉ người thêm hoặc admin xoá được; bài cũ chưa có người thêm nên chỉ admin xoá được) rồi nhập lại.
- Sau khi API redeploy: bài mới nhập xong phải có `"has_pdf": true` ở `GET /api/v1/papers/{id}/status`. Nếu `false`, kiểm tra `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` và bucket `papers`.

**f. Dọn dẹp sau khi đăng nhập chạy tốt**

- Vercel web: xoá `ACCESS_PASSWORD` và `SESSION_SECRET` (không còn dùng).
- (Nên) Groq Console → Settings → Data Controls → bật **Zero Data Retention**.
- Muốn buộc mọi người đăng nhập lại: Supabase → Authentication → Users → thu hồi phiên.

## 5. Giới hạn cần biết

- **Quota miễn phí mỗi ngày (giờ Việt Nam, reset 0 giờ):** 10 câu hỏi và 1 bài mới cho mỗi người, cộng trần chung 40 câu hỏi và 5 bài mới cho cả hệ thống (cấu hình bằng biến `FREE_*` / `GLOBAL_*` ở project API). Bài đã có trong thư viện đọc và hỏi bình thường; nhập lại bài đã có không tốn lượt; lỗi thì lượt được hoàn lại.
- **Tải lên tối đa 4 MB** (Vercel giới hạn body request 4.5 MB). PDF lớn hơn thì nhập qua arXiv, nơi server tự tải file với giới hạn **30 MB**.
- **Quota embedding Gemini miễn phí: 1.000 lượt mỗi ngày**, đặt lại vào nửa đêm giờ Pacific (khoảng 14:00, hoặc 15:00 sau khi Mỹ hết giờ mùa hè, theo giờ Việt Nam). Mỗi đoạn văn được embed một lần (khoảng vài chục đến vài trăm lượt mỗi bài), nên nhập vài bài liên tiếp có thể chạm trần; bài chạm quota khi embed có thể bị `failed` (thông báo trong app chỉ nêu các nguyên nhân thường gặp, vì API không trả lý do lỗi) và `/ask` trả 429 nếu quota AI hết.
- **Hàm Vercel tối đa 300 giây.** Nếu việc index bị cắt giữa chừng, bài kẹt ở `processing` và được báo `failed` sau 15 phút.
- **Chất lượng trích dẫn chưa đạt mục tiêu.** Xem phần Evaluation trong README gốc: mô hình không bịa số trích dẫn nhưng hay bỏ sót, nên không phải câu trả lời nào cũng có chip `[n]`. Hàng nguồn dưới mỗi câu trả lời luôn hiện đủ.
- **Tên "Paper Library"** nằm ở `web/lib/brand.ts`. Còn việc kiểm tra tên có trùng ứng dụng khác không trước khi công khai.
