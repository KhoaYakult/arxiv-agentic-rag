// Goi FastAPI tu SERVER Next.js. Day la cho DUY NHAT doc API_BASE / APP_API_KEY.
import "server-only";
import { NextResponse } from "next/server";
import { routeShape } from "@/lib/observability";
import { reportServerIssue } from "@/lib/report-server";
import { createSupabaseServer } from "@/lib/supabase/server";
import type { ShowcasePaper } from "@/lib/types";

export type ApiErrorCode =
  | "quota_exhausted" | "too_large" | "not_pdf" | "invalid_id" | "not_found" | "timeout"
  | "backend_down" | "unauthorized" | "bad_request" | "server_error" | "arxiv_too_large"
  | "ask_quota" | "ingest_quota" | "global_ask_quota" | "global_ingest_quota" | "provider_busy"
  | "forbidden" | "blocked" | "signups_closed" | "conflict" | "paper_too_long"
  | "own_key_invalid" | "own_key_quota" | "own_key_busy" | "own_key_off" | "own_key_check_failed" | "ask_own_quota" | "rate_limited";

export const ERROR_MESSAGES: Record<ApiErrorCode, string> = {
  quota_exhausted:
    "Dịch vụ AI đang quá tải hoặc đã hết lượt miễn phí. Hãy thử lại sau ít phút; nếu vẫn lỗi, lượt miễn phí sẽ được cấp lại vào khoảng 14–15 giờ chiều.",
  too_large: "File lớn hơn 4 MB. Với bài trên arXiv, hãy dùng ô “Nhập từ arXiv”.",
  not_pdf: "File này không phải PDF hợp lệ.",
  invalid_id: "Mã bài báo không hợp lệ.",
  not_found: "Không tìm thấy bài báo.",
  timeout: "Máy chủ phản hồi quá lâu. Hãy thử lại.",
  backend_down: "Không kết nối được máy chủ. Hãy thử lại sau ít phút.",
  unauthorized: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.",
  bad_request: "Yêu cầu không hợp lệ.",
  server_error: "Máy chủ gặp lỗi. Hãy thử lại.",
  arxiv_too_large: "PDF trên arXiv lớn hơn 30 MB, chưa hỗ trợ.",
  ask_quota: "Bạn đã dùng hết lượt hỏi hôm nay. Lượt mới có lúc 0 giờ.",
  ingest_quota: "Bạn đã dùng hết lượt thêm bài hôm nay. Bài đã có trong thư viện vẫn đọc được. Lượt mới có lúc 0 giờ.",
  global_ask_quota: "Hôm nay hệ thống đã hết lượt hỏi miễn phí. Quay lại sau 0 giờ nhé.",
  global_ingest_quota: "Hôm nay hệ thống đã hết lượt thêm bài miễn phí. Quay lại sau 0 giờ nhé.",
  provider_busy: "Đang có nhiều người hỏi cùng lúc, thử lại sau khoảng 1 phút.",
  forbidden: "Chỉ người đã thêm bài này mới xoá được.",
  blocked: "Tài khoản này đang bị tạm khoá.",
  signups_closed: "Hiện tạm ngừng nhận tài khoản mới.",
  conflict: "Bài này đã có người khác thêm. Hãy mở bài có sẵn trong thư viện.",
  own_key_invalid: "Groq không nhận khoá này. Hãy chép lại cả khoá, hoặc tạo khoá mới.",
  own_key_quota: "Khoá Groq của bạn đã hết lượt hôm nay. Hãy thử lại sau, hoặc xoá khoá để dùng lượt miễn phí của app.",
  own_key_busy: "Khoá Groq của bạn đang chạm giới hạn mỗi phút. Thử lại sau khoảng 1 phút.",
  own_key_off: "Tính năng gắn khoá riêng đang tạm tắt.",
  own_key_check_failed: "Chưa kiểm tra được khoá với Groq. Hãy thử lại sau ít phút.",
  ask_own_quota: "Hôm nay bạn đã hỏi tới mức tối đa bằng khoá riêng. Lượt mới có lúc 0 giờ.",
  rate_limited: "Bạn gửi hơi nhanh. Hãy thử lại sau ít phút.",
  paper_too_long:
    "Bài này quá dài so với bản miễn phí. Hiện app nhận bài khoảng 40–80 trang tuỳ mật độ chữ. Lượt thêm bài của bạn không bị trừ.",
};

export function apiError(code: ApiErrorCode, status: number, message = ERROR_MESSAGES[code]): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

// Retry-After (giay) tu API -> cau noi ro phai cho bao lau. Header la / thieu -> cau chung.
export function slowDownMessage(retryAfter: string | null): string {
  const s = Number(retryAfter);
  if (!Number.isInteger(s) || s < 1 || s > 3600) return ERROR_MESSAGES.rate_limited;
  return `Bạn gửi hơi nhanh. Thử lại sau ${s <= 90 ? `${s} giây` : `${Math.ceil(s / 60)} phút`}.`;
}

export function errorFromStatus(status: number): { code: ApiErrorCode; status: number } {
  if (status === 413) return { code: "too_large", status: 413 };
  if (status === 429) return { code: "quota_exhausted", status: 429 };
  if (status === 404) return { code: "not_found", status: 404 };
  if (status === 400 || status === 422) return { code: "bad_request", status: 400 };
  if (status === 504) return { code: "timeout", status: 504 };
  // 502/503 tu API (Vercel/Supabase dang tam dung hoac khoi dong lai) = tam thoi, client coi nhu offline va tu thu lai.
  if (status === 502 || status === 503) return { code: "backend_down", status: 502 };
  // 401/403 tu FastAPI = APP_API_KEY cua web sai -> loi cau hinh server, khong phai loi phien.
  return { code: "server_error", status: 502 };
}

// Ma loi API tra trong detail.code ma web hieu va hien dung thong bao rieng.
const DETAIL_CODES = new Set<ApiErrorCode>([
  "ask_quota", "ingest_quota", "global_ask_quota", "global_ingest_quota", "provider_busy",
  "forbidden", "blocked", "signups_closed", "conflict", "not_found", "quota_exhausted", "backend_down", "server_error",
  "paper_too_long",
  "own_key_invalid", "own_key_quota", "own_key_busy", "own_key_off", "own_key_check_failed", "ask_own_quota", "rate_limited",
]);

export function errorFromBackend(status: number, body: unknown): { code: ApiErrorCode; status: number } {
  const detail = (body as { detail?: unknown } | null)?.detail;
  const code = typeof detail === "object" && detail !== null ? (detail as { code?: unknown }).code : undefined;
  // Token Supabase het han/sai = het phien nguoi dung (khac voi 401 do APP_API_KEY sai o errorFromStatus).
  if (status === 401 && code === "invalid_token") return { code: "unauthorized", status: 401 };
  if (typeof code === "string" && DETAIL_CODES.has(code as ApiErrorCode)) return { code: code as ApiErrorCode, status };
  return errorFromStatus(status);
}

function backendUrl(path: string): string {
  const base = (process.env.API_BASE ?? "").replace(/\/+$/, "");
  return `${base}${base.endsWith("/api/v1") ? "" : "/api/v1"}${path}`;
}

type BackendInit = Omit<RequestInit, "signal"> & { timeoutMs?: number; signal?: AbortSignal; accessToken?: string };

export async function backendFetch(path: string, init: BackendInit = {}): Promise<Response> {
  const { timeoutMs = 30_000, signal, accessToken, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (process.env.APP_API_KEY) headers.set("X-API-Key", process.env.APP_API_KEY);
  // signal cua client (nut Dung) + timeout: huy mot trong hai la huy luon request len API.
  const timeout = AbortSignal.timeout(timeoutMs);
  return fetch(backendUrl(path), {
    ...rest, headers, cache: "no-store", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
}

// Phong thu theo chieu sau: proxy.ts da chan, route handler van tu lay token cua nguoi dung.
async function accessToken(): Promise<string | null> {
  const supabase = await createSupabaseServer();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

// Cho route handler goi thang backendFetch: tra token, hoac response 401 de tra ve luon.
export async function requireAccessToken(): Promise<string | NextResponse> {
  return (await accessToken()) ?? apiError("unauthorized", 401);
}

// API tu choi token ma Supabase van nhan (khoa HS256 cu, lech iss, dong ho...): xoa cookie phien o
// day, neu khong proxy.ts thay getUser() hop le -> /thu-vien -> 401 -> ... lap vo han.
async function clearSupabaseSession(): Promise<void> {
  try {
    await (await createSupabaseServer()).auth.signOut({ scope: "local" });
  } catch (err) {
    console.error(`[backend] khong xoa duoc phien Supabase: ${err instanceof Error ? err.name : "loi"}`);
  }
}

// Status khi ham API bi sap / qua tai: luc do Sentry cua API khong chay, chi web bao duoc.
const API_FAILED = new Set([500, 502, 503, 504]);

function report(name: string, path: string, status?: number): Promise<void> {
  return reportServerIssue(name, { path: routeShape(path), ...(status ? { status } : {}) });
}

// Loi khi goi API hoac doc body. Tra true neu la qua gio. Nguoi dung bam Dung (signal cua client da huy,
// Next dung ly do ResponseAborted) khong phai su co.
async function reportThrown(err: unknown, path: string, signal: AbortSignal | undefined, name: string, status?: number): Promise<boolean> {
  const errorName = err instanceof Error ? err.name : "";
  const timedOut = errorName === "TimeoutError" || errorName === "AbortError";
  if (!signal?.aborted) {
    if (!timedOut) await report(name, path, status);
    else if (errorName === "TimeoutError") await report("api_failed", path, 504); // gioi han do web tu dat
  }
  return timedOut;
}

export async function proxyJson(path: string, init: BackendInit = {}): Promise<NextResponse> {
  const token = await accessToken();
  if (!token) return apiError("unauthorized", 401);
  let r: Response;
  try {
    r = await backendFetch(path, { ...init, accessToken: token });
  } catch (err) {
    const timedOut = await reportThrown(err, path, init.signal, "api_unreachable");
    return timedOut ? apiError("timeout", 504) : apiError("backend_down", 502);
  }
  if (r.status === 204) return new NextResponse(null, { status: 204 });
  if (r.ok) {
    try {
      return NextResponse.json(await r.json(), { status: r.status });
    } catch (err) {
      const timedOut = await reportThrown(err, path, init.signal, "api_misconfigured", r.status);
      if (!timedOut) console.error(`[backend] ${path} -> HTTP ${r.status} nhung body khong phai JSON`);
      return timedOut ? apiError("timeout", 504) : apiError("server_error", 502);
    }
  }
  const body = await r.json().catch(() => null);
  const e = errorFromBackend(r.status, body);
  if (e.code === "unauthorized") await clearSupabaseSession();
  if (e.code === "server_error") console.error(`[backend] ${path} -> HTTP ${r.status}`);
  // own_key_*: Groq hoac khoa cua nguoi dung, API van chay tot.
  if (API_FAILED.has(r.status) && !e.code.startsWith("own_key_")) await report("api_failed", path, r.status);
  // Con lai chi web nhin thay: sai APP_API_KEY, ma la, hoac 404 khong phai cua API (API_BASE tro nham).
  else if (e.code === "server_error" || (r.status === 404 && (body as { detail?: unknown } | null)?.detail === undefined)) {
    await report("api_misconfigured", path, r.status);
  }
  if (e.code === "rate_limited") return apiError(e.code, e.status, slowDownMessage(r.headers.get("retry-after")));
  return apiError(e.code, e.status);
}

// Trang gioi thieu cong khai: bai arXiv that trong thu vien. Khong can phien nguoi dung (route API chi doi X-API-Key).
// Cache 1 gio; moi loi -> [] (trang van hien, chi an phan ke).
export async function getShowcase(): Promise<ShowcasePaper[]> {
  try {
    const headers = new Headers();
    if (process.env.APP_API_KEY) headers.set("X-API-Key", process.env.APP_API_KEY);
    const r = await fetch(backendUrl("/library/showcase"), {
      headers, next: { revalidate: 3600 }, signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return [];
    const body = (await r.json()) as { papers?: unknown };
    if (!Array.isArray(body.papers)) return [];
    return body.papers.filter(
      (p): p is ShowcasePaper => typeof p?.arxiv_id === "string" && typeof p?.title === "string",
    );
  } catch {
    return [];
  }
}
