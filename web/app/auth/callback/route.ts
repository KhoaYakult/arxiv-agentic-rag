// Google -> Supabase -> day: doi ma lay phien (ghi cookie), roi ve trang next (chi duong dan noi bo).
import { NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/validate";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = safeNextPath(url.searchParams.get("next") ?? "/thu-vien");
  if (code) {
    const supabase = await createSupabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next === "/" ? "/thu-vien" : next, url.origin));
  }
  return NextResponse.redirect(new URL("/?error=login", url.origin));
}
