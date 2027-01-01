// web/lib/client-api.ts - goi /api/* tu trinh duyet (KHONG bao gio goi thang FastAPI).
import type { AskResult, Conversation, Me, Paper, PaperSummary, StatusResult, UploadResult } from "@/lib/types";

export class ApiCallError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message);
  }
}

async function call<T>(input: string, init?: RequestInit): Promise<T> {
  // Nguoi dung bam Dung giua luc doc body -> van phai ra AbortError (khong tra null / loi gia).
  const throwIfAborted = () => {
    if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  };
  let r: Response;
  try {
    r = await fetch(input, init);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiCallError("backend_down", "Không kết nối được máy chủ. Kiểm tra mạng và thử lại.", 0);
  }
  throwIfAborted();
  if (r.status === 401) {
    // Can tai lai toan trang (xoa state) nen khong dung router.push.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/?next=${encodeURIComponent(location.pathname + location.search)}`);
    throw new ApiCallError("unauthorized", "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.", 401);
  }
  if (r.status === 204) return undefined as T;
  const body = await r.json().catch(() => null);
  throwIfAborted();
  // 429 khong phai JSON cua ta = tuong lua Vercel chan truoc khi toi code.
  if (r.status === 429 && !body?.error) {
    throw new ApiCallError("rate_limited", "Mạng của bạn đang gửi quá nhiều yêu cầu. Thử lại sau khoảng 1 phút.", 429);
  }
  if (!r.ok) {
    throw new ApiCallError(body?.error?.code ?? "server_error", body?.error?.message ?? "Máy chủ gặp lỗi. Hãy thử lại.", r.status);
  }
  return body as T;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  me: () => call<Me>("/api/me"),
  deleteMe: () => call<void>("/api/me", { method: "DELETE" }),
  saveGroqKey: (key: string) => call<{ last4: string }>("/api/me/keys/groq", { ...json({ key }), method: "PUT" }),
  deleteGroqKey: () => call<void>("/api/me/keys/groq", { method: "DELETE" }),
  papers: () => call<{ papers: Paper[]; total: number }>("/api/papers"),
  upload: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return call<UploadResult>("/api/papers/upload", { method: "POST", body: fd });
  },
  importArxiv: (arxivId: string) => call<UploadResult>("/api/papers/arxiv", json({ arxiv_id: arxivId })),
  status: (id: string) => call<StatusResult>(`/api/papers/${encodeURIComponent(id)}/status`),
  remove: (id: string) => call<void>(`/api/papers/${encodeURIComponent(id)}`, { method: "DELETE" }),
  summary: (id: string) => call<PaperSummary>(`/api/papers/${encodeURIComponent(id)}/summary`),
  pdfUrl: (id: string) => call<{ url: string; expires_in: number }>(`/api/papers/${encodeURIComponent(id)}/pdf-url`),
  conversation: (id: string) => call<Conversation>(`/api/papers/${encodeURIComponent(id)}/conversation`),
  newConversation: (id: string) =>
    call<{ thread_id: string }>(`/api/papers/${encodeURIComponent(id)}/conversation`, { method: "POST" }),
  ask: (body: { question: string; paper_id: string; thread_id?: string | null }, signal?: AbortSignal) =>
    call<AskResult>("/api/ask", { ...json(body), signal }),
};
