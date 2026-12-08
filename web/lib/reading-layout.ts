// web/lib/reading-layout.ts - bo cuc man doc (Chat / Ca hai / PDF) + chieu rong cot chat. Ham thuan, khong nem loi.
export type LayoutMode = "chat" | "both" | "pdf";

export const DEFAULT_CHAT_WIDTH = 600;
export const MIN_CHAT = 360;
export const MIN_PDF = 380;
export const KEY_STEP = 24;
export const KEY_STEP_BIG = 96;
export const STORAGE_KEY = "pl.reading.v1";

const MODES: readonly LayoutMode[] = ["chat", "both", "pdf"];

// Cot chat >= MIN_CHAT va de lai >= MIN_PDF cho PDF; container qua nho thi uu tien MIN_CHAT.
// Dau vao khong huu han (NaN/Infinity, vd container chua do duoc) -> chieu rong mac dinh.
export function clampChatWidth(w: number, containerWidth: number): number {
  if (!Number.isFinite(w) || !Number.isFinite(containerWidth)) return Math.max(MIN_CHAT, DEFAULT_CHAT_WIDTH);
  return Math.max(MIN_CHAT, Math.min(containerWidth - MIN_PDF, w));
}

export function loadLayout(storage: Pick<Storage, "getItem"> | null): { mode: LayoutMode; chatWidth: number } {
  const fallback = { mode: "both" as LayoutMode, chatWidth: DEFAULT_CHAT_WIDTH };
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object") return fallback;
    const { mode, chatWidth } = v as { mode?: unknown; chatWidth?: unknown };
    if (typeof mode !== "string" || !MODES.includes(mode as LayoutMode)) return fallback;
    if (typeof chatWidth !== "number" || !Number.isFinite(chatWidth) || chatWidth < MIN_CHAT) return fallback;
    return { mode: mode as LayoutMode, chatWidth };
  } catch {
    return fallback;
  }
}

export function saveLayout(storage: Pick<Storage, "setItem"> | null, v: { mode: LayoutMode; chatWidth: number }): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ mode: v.mode, chatWidth: v.chatWidth }));
  } catch {
    // quota / che do rieng tu: bo qua, day chi la so thich giao dien
  }
}

// Khong co PDF -> chi chat; man hep khong du cho 2 cot -> "both" thanh chat.
export function effectiveMode(mode: LayoutMode, hasPdf: boolean, narrow: boolean): LayoutMode {
  if (!hasPdf) return "chat";
  if (narrow && mode === "both") return "chat";
  return mode;
}
