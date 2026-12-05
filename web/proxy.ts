// Gac cong (Next 16: "proxy" thay "middleware"): 3 trang cong khai, con lai can phien Supabase.
import { NextResponse, type NextRequest } from "next/server";
import { refreshSession } from "@/lib/supabase/session";

export const PUBLIC_PATHS = new Set(["/", "/quyen-rieng-tu", "/auth/callback"]);

// Giu cookie phien vua lam moi (va Cache-Control cua thu vien) khi tra ve redirect/json thay cho response goc.
function withCookies(target: NextResponse, from: NextResponse): NextResponse {
  from.cookies.getAll().forEach((c) => target.cookies.set(c));
  const cc = from.headers.get("cache-control");
  if (cc) target.headers.set("cache-control", cc);
  return target;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const { response, userId } = await refreshSession(request);

  // Da dang nhap ma vao trang gioi thieu -> thang thu vien.
  if (pathname === "/" && userId) return withCookies(NextResponse.redirect(new URL("/thu-vien", request.url)), response);
  if (PUBLIC_PATHS.has(pathname) || userId) return response;

  if (pathname.startsWith("/api/")) {
    return withCookies(
      NextResponse.json(
        { error: { code: "unauthorized", message: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." } },
        { status: 401 },
      ),
      response,
    );
  }
  const url = new URL("/", request.url);
  url.searchParams.set("next", pathname + search);
  return withCookies(NextResponse.redirect(url), response);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt).*)"],
};
