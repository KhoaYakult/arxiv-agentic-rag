import { expect, test } from "@playwright/test";
import { appAlert, login } from "./helpers";

test("arXiv import walks through progress and opens the paper", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: "Thêm bài báo" }).click();
  await page.getByLabel("Nhập từ arXiv").fill("https://arxiv.org/abs/2401.15884");
  await page.getByRole("button", { name: "Thêm" }).click();
  // Khi hop thoai mo co 2 khoi tien trinh (hop thoai + trang) -> chi xet khoi trong hop thoai.
  await expect(page.getByRole("dialog").getByText("Đọc, tách đoạn và lập chỉ mục")).toBeVisible();
  await expect(page).toHaveURL(/\/p\/arxiv-2401.15884$/, { timeout: 15_000 });
  await expect(page.getByRole("navigation", { name: "Bài báo" }).getByText("Paper 2401.15884")).toBeVisible();
});

test("oversized and non-PDF files are rejected client-side", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: "Thêm bài báo" }).click();
  await page.getByLabel("Chọn file PDF").setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("hello") });
  await expect(appAlert(page)).toContainText("không phải PDF");
  await page.getByLabel("Chọn file PDF").setInputFiles({
    name: "big.pdf", mimeType: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF"), Buffer.alloc(4 * 1024 * 1024)]),
  });
  await expect(appAlert(page)).toContainText("lớn hơn 4 MB");
});

test("delete asks for confirmation", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: "Thêm bài báo" }).click();
  // Tao 1 paper rieng cho test nay roi xoa - khong dung vao paper cac spec khac can.
  await page.getByLabel("Nhập từ arXiv").fill("2401.99999");
  await page.getByRole("button", { name: "Thêm" }).click();
  await expect(page).toHaveURL(/\/p\/arxiv-2401.99999$/, { timeout: 15_000 });
  await page.getByRole("button", { name: "Tùy chọn cho Paper 2401.99999" }).click();
  await page.getByRole("menuitem", { name: "Xoá bài báo" }).click();
  await page.getByRole("button", { name: "Xoá", exact: true }).click();
  await expect(page).toHaveURL(/\/thu-vien$/);
  await expect(page.getByRole("heading", { name: "Thư viện" })).toBeVisible();
  // Cho 1 bia da biet hien truoc, de kiem tra "khong con" khong rong tuech.
  await expect(page.getByRole("button", { name: /Attention Is All You Need/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Paper 2401\.99999/ })).toHaveCount(0);
});

test("collapsed sidebar's expand button does not cover the paper title", async ({ page }) => {
  await login(page, "alice", "/p/arxiv-1706.03762");
  const title = page.getByRole("heading", { name: /Attention Is All You Need/ });
  await expect(title).toBeVisible();
  await page.getByRole("button", { name: "Thu gọn thanh bên" }).click();
  const expand = page.getByRole("button", { name: "Mở thanh bên" });
  await expect(expand).toBeVisible();
  const b = (await expand.boundingBox())!;
  const t = (await title.boundingBox())!;
  // Nut noi (absolute) o goc trai: tieu de phai bat dau ben phai nut, khong chong len nhau.
  expect(t.x).toBeGreaterThanOrEqual(b.x + b.width);
});

test("sidebar 'Thêm bài báo' lands on the library with the add dialog open", async ({ page }) => {
  await login(page, "alice", "/p/arxiv-1706.03762");
  await page.getByRole("link", { name: "Thêm bài báo" }).click();
  await expect(page).toHaveURL(/\/thu-vien$/);
  await expect(page.getByRole("dialog").getByLabel("Nhập từ arXiv")).toBeVisible();
});
