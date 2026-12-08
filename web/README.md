# Giao diện web (Next.js)

Giao diện đọc bài báo cho ArXiv Agentic RAG: thư viện bài (danh sách mục lục, lọc theo chủ đề arXiv), màn đọc với hội thoại hỏi đáp có trích dẫn và khung xem PDF gốc cạnh nhau, đoạn trích được tô sáng khi bấm vào số trang. Đây là bản thay thế cho giao diện Streamlit trước đây.

Tên sản phẩm là **Paper Library** (chốt 2026-12-05), nằm duy nhất ở `web/lib/brand.ts`; code đọc `BRAND`, không viết tên ở chỗ khác.

Công nghệ: Next.js 16.4 (App Router, `proxy.ts`), React 19, Tailwind 4, shadcn/ui (Radix), react-pdf 11, react-markdown.

## 1. Tổng quan

Đăng nhập bằng Google qua Supabase Auth. Trình duyệt giữ cookie phiên của Supabase (do `@supabase/ssr` ghi và `proxy.ts` làm mới); server Next.js gửi access token đó lên API dạng `Authorization: Bearer`.

```
Trình duyệt
   │  (cookie phiên Supabase)
   ▼
web/  Next.js 16 · App Router · TypeScript      ← project Vercel riêng, Root Directory = web/
   ├─ trang: / (giới thiệu + đăng nhập), /thu-vien (danh sách bài), /p/[paperId] (màn đọc: hội thoại + PDF)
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
| `/thu-vien` | Đã đăng nhập | Danh sách bài (mockup E7), **không có sidebar**: thanh trên (tên app, nút "Thêm bài báo", menu tài khoản); mỗi bài là một dòng đánh số, tên bài chữ serif là link vào màn đọc, kèm một dòng xem trước (`abstract_preview` từ `GET /papers`), chủ đề và thời gian thêm (tác giả và mã arXiv hiện trong phần "Tóm tắt"). Hàng thẻ lọc theo chủ đề arXiv (tên tiếng Việt; "Tất cả" đầu tiên, tối đa 5 chủ đề nhiều bài nhất, phần còn lại gộp vào "Khác"). "Tải lên" chỉ gồm PDF người dùng tự tải; bài arXiv chưa có chủ đề (chưa backfill) nằm ở "Khác". Nút "Tóm tắt" / "Thu gọn" mở abstract ngay tại dòng (`GET /papers/{id}/summary`), mở được nhiều dòng cùng lúc; xoá bài bằng nút "Xoá bài" trong dòng (chỉ người thêm hoặc admin) |
| `/p/[paperId]` | Đã đăng nhập | Màn đọc (mockup R1), **không có sidebar**. Đầu trang: "← Thư viện", tên bài + mã arXiv, nút chuyển bố cục **Chat · Cả hai · PDF**, "arXiv ↗", "Trò chuyện mới" (có tooltip) và menu tài khoản có vòng quota. Ở màn rộng (từ 1024 px) chat và PDF nằm cạnh nhau, ngăn giữa kéo được (xem dưới); dưới 1024 px khung PDF là toàn màn hình và trên điện thoại là bottom sheet. Bài không có PDF gốc (`has_pdf=false`) không hiện nút chuyển bố cục; bấm chip `tr. N` mở khung PDF toàn màn hình, khung này tự nói rõ khi không có PDF gốc |
| `/quyen-rieng-tu` | Mọi người | Trang quyền riêng tư |

Cả app dùng một giao diện xanh đậm kiểu thư viện (nền #15291f, vàng đồng #d9b86c, kem #efe6d2; font Literata cho tiêu đề và Be Vietnam Pro cho chữ thường) qua lớp `.theme-library` đặt trên `<body>` (`app/layout.tsx`). Font nạp bằng `next/font/google` (biến `--nf-literata`, `--nf-be-vietnam`).

**Bố cục màn đọc.** Cột chat tối thiểu 360 px, cột PDF tối thiểu 380 px, mặc định chat rộng 600 px. Ngăn giữa (`role="separator"`) kéo bằng chuột hoặc phím: mũi tên ±24 px, Shift + mũi tên ±96 px, nhấp đúp để về mặc định. Bố cục (Chat / Cả hai / PDF) và độ rộng cột chat lưu trong `localStorage` ở khoá `pl.reading.v1` (giá trị hỏng hoặc ngoài khoảng thì quay về mặc định); lúc tải trang không có chuyển động để bố cục đã lưu không "chạy" vào.

**Bộ chuyển động.** Biến CSS trong `app/globals.css`: `--ease` = `cubic-bezier(0.22, 1, 0.36, 1)`, `--t-micro` 120 ms, `--t-short` 220 ms, `--t-long` 420 ms. Lớp dùng chung: `.rise` (nội dung hiện lên), `.press` (nhấn nút), `.fill-bar` (vòng/thanh quota), `.pdf-mark` (vệt tô sáng đoạn trích trong PDF). Chỉ animate `transform` và `opacity` (không bao giờ animate `width`/`height`; thanh quota dùng `scaleX`). Khi người dùng bật "giảm chuyển động" của hệ điều hành thì mọi animation và transition rút còn gần 0 ms. Thông báo nạp bài (`IngestToasts`) gắn ở cấp app nên hiện ở mọi trang.

**Header bảo mật** (`next.config.ts`, mọi đường dẫn): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'` (không cho nhúng app vào iframe), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` tắt camera, micro, vị trí; `poweredByHeader` tắt.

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

> **Chạy `db/migrations/2026-12-04_accounts.sql` và `db/migrations/2026-12-06_arxiv_category.sql` trên Supabase TRƯỚC khi push/deploy phiên bản API này** (và `2026-10-25_has_pdf.sql` nếu chưa chạy). Push `main` sẽ tự deploy API; chưa migrate thì upload, nhập arXiv, danh sách bài và hỏi đáp đều lỗi 500 vì API đọc/ghi `papers.uploaded_by`, `papers.arxiv_category` và các bảng tài khoản.

Thứ tự quan trọng: làm Google và Supabase trước, rồi migration, rồi API và web.

Bản có trang giới thiệu và thư viện kiểu mới (Paper Library) **không thêm biến môi trường**. Sau khi deploy, mở `/` và kiểm tra mục "Đang có trong thư viện" hiện bài (kết quả được cache 1 giờ, nên bài mới nhập có thể chậm tới 1 giờ mới hiện).

**Đợt màn đọc R1 + danh sách E7 (nhánh `phase-2.7a-reading`, chưa deploy, chưa merge vào `main`)** thêm một migration và một script chạy tay:

1. SQL Editor → chạy `db/migrations/2026-12-06_arxiv_category.sql` (thêm cột `papers.arxiv_category`, chạy lại không lỗi) **trước khi push API**.
2. Sau khi API đã deploy, từ thư mục gốc repo (cần `DATABASE_URL` trong `.env`): `python scripts/backfill_arxiv_meta.py` chạy thử (chỉ in ra, không ghi), xem kết quả rồi `python scripts/backfill_arxiv_meta.py --apply` (chạy một lần). Script hỏi API arXiv (tối đa 50 mã mỗi lần gọi, nghỉ 3 giây) và chỉ điền `authors` / `arxiv_category` ở chỗ đang NULL cho bài đã nhập từ trước; chưa chạy thì các bài đó nằm ở thẻ "Khác".
3. Supabase → Authentication → Sign In / Providers → **tắt Email** (chỉ dùng Google; xem mục b.1).
4. Vercel web: xoá `ACCESS_PASSWORD` và `SESSION_SECRET` nếu vẫn còn.
5. `/docs`, `/redoc`, `/openapi.json` của API bị tắt khi có biến `VERCEL` (chỉ còn ở máy local), nên đừng dùng chúng để kiểm production; dùng `curl` tới các route.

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
