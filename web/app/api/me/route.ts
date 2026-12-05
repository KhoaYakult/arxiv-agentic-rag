import { proxyJson } from "@/lib/backend";

export const dynamic = "force-dynamic";

export async function GET() {
  return proxyJson("/me");
}

export async function DELETE() {
  return proxyJson("/me", { method: "DELETE" });
}
