import * as Sentry from "@sentry/nextjs";
import { SENTRY_OPTIONS } from "@/lib/observability";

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

export const onRequestError = Sentry.captureRequestError;
