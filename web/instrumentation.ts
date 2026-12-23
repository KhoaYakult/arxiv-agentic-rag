import * as Sentry from "@sentry/nextjs";
import { routeShape, SENTRY_OPTIONS } from "@/lib/observability";

const EVERY_MS = 5 * 60_000;
const lastSent = new Map<string, number>();

export function register() {
  if (!SENTRY_OPTIONS.enabled) return;
  try {
    Sentry.init({
      ...SENTRY_OPTIONS,
      serverName: "web", // mac dinh la ten may
      // Chi bao loi, khong gui phien: ProcessSession dem phien cua tien trinh, Http dem phien theo
      // request (va ghi URL that cua request lam ten su kien).
      integrations: (defaults) => defaults.filter((i) => i.name !== "ProcessSession" && i.name !== "Http"),
    });
  } catch (err) {
    // Khong in thong diep loi: co the chua DSN.
    console.warn(`[sentry] tat bao loi: khoi dong that bai (${err instanceof Error ? err.name : "loi"})`);
  }
}

// Cung route + cung loai loi toi da 1 lan / 5 phut / instance: 1 trang hong khong dot het han muc.
export const onRequestError: typeof Sentry.captureRequestError = (error, request, context) => {
  const key = `${routeShape(context.routePath)} ${error instanceof Error ? error.name : typeof error}`;
  const now = Date.now();
  if (now - (lastSent.get(key) ?? -EVERY_MS) < EVERY_MS) return;
  lastSent.set(key, now);
  Sentry.captureRequestError(error, request, context);
};
