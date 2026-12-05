// Client Supabase o TRINH DUYET: chi dung de dang nhap Google va dang xuat. Khoa anon la cong khai.
import { createBrowserClient } from "@supabase/ssr";

export function createSupabaseBrowser() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
}
