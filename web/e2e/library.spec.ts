import { expect, test, type Page } from "@playwright/test";
import { appAlert, login } from "./helpers";

const ATT = "Attention Is All You Need";

// Dong (li) cua 1 bai trong danh sach /thu-vien: tim theo link tieu de.
const row = (page: Page, title: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name: title, exact: true }) });

test("index shows category tabs and filters the list", async ({ page }) => {
  await login(page);
  await expect(page.getByRole("heading", { name: "Thư viện" })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Chủ đề" });
  await expect(tabs.getByRole("button", { name: /^Tất cả/ })).toHaveAttribute("aria-pressed", "true");
  await expect(tabs.getByRole("button", { name: /^Ngôn ngữ/ })).toBeVisible();
  await expect(tabs.getByRole("button", { name: /^Tải lên/ })).toBeVisible();
  await expect(page.getByRole("link", { name: ATT, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Old paper without PDF", exact: true })).toBeVisible();

  // Chi bai tai PDF len (khong co ma arXiv) nam trong "Tải lên".
  await tabs.getByRole("button", { name: /^Tải lên/ }).click();
  await expect(page.getByRole("link", { name: "Old paper without PDF", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: ATT, exact: true })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1); // chi mot dong: bai tai PDF len duy nhat

  await tabs.getByRole("button", { name: /^Ngôn ngữ/ }).click();
  await expect(page.getByRole("link", { name: ATT, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Old paper without PDF", exact: true })).toHaveCount(0);

  await tabs.getByRole("button", { name: /^Tất cả/ }).click();
  await expect(page.getByRole("link", { name: "Old paper without PDF", exact: true })).toBeVisible();
});

test("summary peek opens and collapses; title opens the reading screen", async ({ page }) => {
  await login(page);
  const att = row(page, ATT);
  const region = att.getByRole("region", { name: `Tóm tắt: ${ATT}`, includeHidden: true }) // khi dong: aria-hidden;
  const toggle = att.getByRole("button", { name: /^(Tóm tắt|Thu gọn)$/ });
  await expect(toggle).toHaveText("Tóm tắt");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveText("Thu gọn");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  // Chi xet trong vung tom tat: dong xem truoc (abstract_preview) cung co cau dau tien.
  await expect(region.getByText(/dominant sequence transduction models/)).toBeVisible();
  await expect(att.getByRole("link", { name: "Đọc bài này" })).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveText("Tóm tắt");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(region).toHaveCSS("opacity", "0"); // dong xong (chuyen dong 160 ms), noi dung van trong DOM nhung an

  await att.getByRole("link", { name: ATT, exact: true }).click();
  await expect(page).toHaveURL(/\/p\/arxiv-1706\.03762$/);
});

test("arXiv import walks through progress and opens the paper", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: "Thêm bài báo" }).click();
  await page.getByLabel("Nhập từ arXiv").fill("https://arxiv.org/abs/2401.15884");
  await page.getByRole("button", { name: "Thêm" }).click();
  // Khi hop thoai mo co 2 khoi tien trinh (hop thoai + trang) -> chi xet khoi trong hop thoai.
  await expect(page.getByRole("dialog").getByText("Đọc, tách đoạn và lập chỉ mục")).toBeVisible();
  await expect(page).toHaveURL(/\/p\/arxiv-2401.15884$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Paper 2401.15884" })).toBeVisible();
});

test("import finishing while reading another paper shows a toast with a link", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: "Thêm bài báo" }).click();
  await page.getByLabel("Nhập từ arXiv").fill("2401.77777");
  await page.getByRole("button", { name: "Thêm" }).click();
  await expect(page.getByRole("dialog").getByText("Đọc, tách đoạn và lập chỉ mục")).toBeVisible();
  // Roi /thu-vien truoc khi bai xong (mock: xong o lan poll thu 2, ~4 giay) -> khong tu chuyen trang, chi bao bang toast.
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: ATT, exact: true }).click();
  await expect(page).toHaveURL(/\/p\/arxiv-1706\.03762$/);
  const toasts = page.getByRole("region", { name: "Thông báo" });
  await expect(toasts.getByText("Đã sẵn sàng")).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/p\/arxiv-1706\.03762$/);
  await toasts.getByRole("link", { name: "Mở bài" }).click();
  await expect(page).toHaveURL(/\/p\/arxiv-2401\.77777$/);
  await expect(page.getByRole("heading", { name: "Paper 2401.77777" })).toBeVisible();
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

test("delete from the row asks for confirmation, then the row is gone", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: "Thêm bài báo" }).click();
  // Tao 1 paper rieng cho test nay roi xoa - khong dung vao paper cac spec khac can.
  await page.getByLabel("Nhập từ arXiv").fill("2401.99999");
  await page.getByRole("button", { name: "Thêm" }).click();
  await expect(page).toHaveURL(/\/p\/arxiv-2401.99999$/, { timeout: 15_000 });
  await page.getByRole("link", { name: "Về thư viện" }).click();
  await expect(page).toHaveURL(/\/thu-vien$/);
  const mine = row(page, "Paper 2401.99999");
  await mine.getByRole("button", { name: "Tóm tắt" }).click();
  await mine.getByRole("button", { name: "Xoá bài" }).click();
  // Huy truoc: bai van con.
  await page.getByRole("button", { name: "Huỷ" }).click();
  await expect(mine).toHaveCount(1);
  await mine.getByRole("button", { name: "Xoá bài" }).click();
  await page.getByRole("button", { name: "Xoá", exact: true }).click();
  await expect(page.getByRole("link", { name: "Paper 2401.99999", exact: true })).toHaveCount(0);
  // Cho 1 dong da biet con hien, de kiem tra "khong con" khong phai do danh sach rong tuech.
  await expect(page.getByRole("link", { name: ATT, exact: true })).toBeVisible();
});
