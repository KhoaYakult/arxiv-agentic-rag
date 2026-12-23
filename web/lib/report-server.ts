import "server-only";
import { SENTRY_OPTIONS } from "@/lib/observability";

const EVERY_MS = 10 * 60_000;
const last = new Map<string, number>();

// Moi loai toi da 1 lan / 10 phut / instance. Khong bao gio nem loi.
export async function reportServerIssue(name: string, data: Record<string, string | number>): Promise<void> {
  const now = Date.now();
  if (!SENTRY_OPTIONS.enabled || now - (last.get(name) ?? -EVERY_MS) < EVERY_MS) return;
  last.set(name, now);
  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.captureMessage(name, { level: "error", fingerprint: [name], contexts: { chi_tiet: data } });
    await Sentry.flush(1500);
  } catch {
    // bo qua: bao loi khong duoc lam hong request
  }
}
