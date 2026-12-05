import { apiError, proxyJson } from "@/lib/backend";
import { checkQuestion, isLookupId } from "@/lib/validate";

export const maxDuration = 120; // CRAG: retrieve -> grade -> (rewrite)* -> generate, 10-30 s, co khi lau hon

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  const paperId = typeof body?.paper_id === "string" ? body.paper_id : "";
  const threadId = typeof body?.thread_id === "string" ? body.thread_id : null;
  if (checkQuestion(question) || !isLookupId(paperId) || (threadId !== null && !/^[0-9a-f-]{36}$/.test(threadId))) {
    return apiError("bad_request", 400);
  }
  return proxyJson("/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, paper_id: paperId, ...(threadId ? { thread_id: threadId } : {}) }),
    timeoutMs: 115_000,
    signal: request.signal, // nut Dung o client -> huy luon request len API
  });
}
