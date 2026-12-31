import { apiError, proxyJson } from "@/lib/backend";
import { isGroqKey } from "@/lib/validate";

export async function PUT(request: Request) {
  const body = (await request.json().catch(() => null)) as { key?: unknown } | null;
  const key = typeof body?.key === "string" ? body.key.trim() : "";
  if (!isGroqKey(key)) return apiError("own_key_invalid", 422); // sai dang: khong gui di dau ca
  return proxyJson("/me/keys/groq", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key }),
  });
}

export async function DELETE() {
  return proxyJson("/me/keys/groq", { method: "DELETE" });
}
