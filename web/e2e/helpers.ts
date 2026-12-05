import { expect, type Page } from "@playwright/test";

const MOCK = "http://127.0.0.1:8799";

// supabase-js (createServerClient) doc phien tu cookie "sb-<host dau tien>-auth-token"; voi URL http://127.0.0.1:8799
// ten = "sb-127-auth-token". Gia tri = "base64-" + base64url(JSON phien) (cookieEncoding mac dinh "base64url").
// access_token = khoa cua mock backend (khong phai JWT that); getUser() se hoi mock /auth/v1/user.
export async function login(page: Page, user: "alice" | "bob" = "alice", next = "/thu-vien") {
  // Moi test bat dau voi chat + dem cau hoi cua nguoi nay trong mock = rong.
  const reset = await page.request.post(`${MOCK}/__reset?user=${user}`);
  expect(reset.status()).toBe(204);
  const session = {
    access_token: `e2e-${user}`, refresh_token: `r-${user}`, token_type: "bearer",
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: user, email: `${user}@example.com`, aud: "authenticated" },
  };
  const value = "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url");
  await page.context().addCookies([{ name: "sb-127-auth-token", value, url: "http://127.0.0.1:3100" }]);
  await page.goto(next);
  await expect(page).not.toHaveURL(/127\.0\.0\.1:3100\/(\?|$)/);
}

// Next.js chen san 1 role=alert (route announcer) vao moi trang -> loai no ra de strict mode khong bao trung.
export const appAlert = (page: Page) => page.locator('[role="alert"]:not(#__next-route-announcer__)');
