import { expect, test } from "@playwright/test";
import { appAlert, login } from "./helpers";

test("chua dang nhap: trang trong app ve trang gioi thieu kem next", async ({ page }) => {
  await page.goto("/p/arxiv-1706.03762");
  await expect(page).toHaveURL(/\/\?next=%2Fp%2Farxiv-1706.03762/);
  await expect(page.getByRole("button", { name: "Đăng nhập bằng Google" })).toBeVisible();
});

test("trang quyen rieng tu cong khai", async ({ page }) => {
  await page.goto("/quyen-rieng-tu");
  await expect(page.getByRole("heading", { name: "Quyền riêng tư" })).toBeVisible();
});

test("API khong phien -> 401 JSON", async ({ request }) => {
  const r = await request.get("/api/papers");
  expect(r.status()).toBe(401);
  expect((await r.json()).error.code).toBe("unauthorized");
});

test("da dang nhap vao / -> thu vien", async ({ page }) => {
  await login(page, "alice", "/");
  await expect(page).toHaveURL(/\/thu-vien$/);
});

test("het phien giua chung -> ve trang gioi thieu kem next", async ({ page, context }) => {
  await login(page, "alice", "/p/arxiv-1706.03762");
  await expect(page.getByRole("heading", { name: /Attention Is All You Need/ })).toBeVisible();
  await context.clearCookies();
  await page.getByLabel("Câu hỏi").fill("Câu hỏi sau khi hết phiên?");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/\?next=%2Fp%2Farxiv-1706.03762/);
});

test("hai nguoi khong thay chat cua nhau", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  await login(a, "alice", "/p/arxiv-1706.03762");
  await a.getByLabel("Câu hỏi").fill("Câu hỏi riêng của Alice?");
  await a.keyboard.press("Enter");
  await expect(a.getByText("41,0 BLEU")).toBeVisible();
  const b = await (await browser.newContext()).newPage();
  await login(b, "bob", "/p/arxiv-1706.03762");
  await expect(b.getByRole("heading", { name: /Attention Is All You Need/ })).toBeVisible();
  await expect(b.getByText("Câu hỏi riêng của Alice?")).toHaveCount(0);
});

test("dong nguoi -> thong bao rieng", async ({ page }) => {
  await login(page, "bob", "/p/arxiv-1706.03762");
  await page.getByLabel("Câu hỏi").fill("Lúc đông người thì sao?");
  await page.keyboard.press("Enter");
  await expect(appAlert(page).or(page.getByText("Đang có nhiều người hỏi cùng lúc, thử lại sau khoảng 1 phút."))).toBeVisible();
  await expect(page.getByText("Đang có nhiều người hỏi cùng lúc, thử lại sau khoảng 1 phút.")).toBeVisible();
});

test("bai cua nguoi khac: khong co nut xoa", async ({ page }) => {
  await login(page, "bob", "/p/arxiv-1706.03762");
  await expect(page.getByRole("heading", { name: /Attention Is All You Need/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Tùy chọn cho/ })).toHaveCount(0);
});
