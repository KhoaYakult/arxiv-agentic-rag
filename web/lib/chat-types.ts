// Kieu tin nhan hien thi + chuyen doi tu server. Lich su chat nay nam o SERVER (Phase 2.6).
import type { ServerMessage, Source } from "@/lib/types";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  sources?: Source[];
  grade?: "yes" | "no";
  rewriteCount?: number;
  elapsedMs?: number;
  error?: string;
  errorCode?: string; // ma loi cua API -> chon nut goi y (vd mo hop thoai khoa rieng)
  question?: string; // cau hoi goc cua 1 tin nhan loi -> nut "Thu lai"
  stopped?: boolean;
}

export function toChatMessages(server: ServerMessage[]): ChatMessage[] {
  return server.map((m) => ({
    id: `s${m.id}`,
    role: m.role,
    content: m.content,
    createdAt: Date.parse(m.created_at),
    sources: m.role === "assistant" ? m.sources : undefined,
  }));
}

export const LEGACY_PREFIX = "pr:chat:";

// Ban cu luu chat trong localStorage. Xoa di va bao 1 lan "lich su cu khong con duoc giu".
export function hadLegacyHistory(storage: Storage | null): boolean {
  try {
    if (!storage) return false;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k?.startsWith(LEGACY_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => storage.removeItem(k));
    return keys.length > 0;
  } catch {
    return false;
  }
}
