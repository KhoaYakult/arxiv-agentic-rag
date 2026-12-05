import { apiError, proxyJson } from "@/lib/backend";
import { isLookupId } from "@/lib/validate";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isLookupId(id)) return apiError("invalid_id", 400);
  return proxyJson(`/papers/${encodeURIComponent(id)}/conversation`);
}

export async function POST(_req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isLookupId(id)) return apiError("invalid_id", 400);
  return proxyJson(`/papers/${encodeURIComponent(id)}/conversation`, { method: "POST" });
}
