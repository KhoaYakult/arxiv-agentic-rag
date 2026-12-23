// Bao loi trinh duyet. SDK Sentry nang khoang 80 KB gzip (do 2026-12-23) nen chi tai khi THAT SU co loi.
import { routeShape, SENTRY_OPTIONS } from "@/lib/observability";

const MAX_PER_PAGE = 5;
// Loi da gui (toi da MAX_PER_PAGE): su kien "error" va global-error co the cung bao mot loi.
const seen = new Set<unknown>();
let sdk: Promise<typeof import("@/lib/sentry-browser")> | null = null;

function ignored(error: unknown): boolean {
  const e = (error ?? {}) as { name?: unknown; message?: unknown; stack?: unknown };
  const text = typeof e.message === "string" ? e.message : String(error ?? "");
  const stack = typeof e.stack === "string" ? e.stack : "";
  return !text || e.name === "AbortError" || text.includes("ResizeObserver loop") || stack.includes("extension://");
}

export async function reportClientError(error: unknown): Promise<void> {
  try {
    if (!SENTRY_OPTIONS.enabled || seen.size >= MAX_PER_PAGE || seen.has(error) || ignored(error)) return;
    seen.add(error);
    // Lay ngay: trong luc tai SDK nguoi dung co the da sang trang khac.
    const page = routeShape(location.pathname);
    sdk ??= import("@/lib/sentry-browser").then((s) => {
      s.init({ ...SENTRY_OPTIONS, defaultIntegrations: false });
      return s;
    });
    (await sdk).captureException(error, { tags: { page } });
  } catch {
    // Khong tai duoc SDK (mat mang, trinh chan quang cao): bo qua, khong lam hong trang.
    sdk = null;
  }
}
