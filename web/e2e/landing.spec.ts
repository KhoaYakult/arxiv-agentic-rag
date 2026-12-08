import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("landing shows L1 hero, demo toggle and the real arXiv shelf", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hỏi bằng tiếng Việt.");
  const chip = page.getByRole("button", { name: "tr. 8" });
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  // Ten bai cung co trong cua so vi du -> chi tim trong vung ke.
  const shelf = page.getByRole("region", { name: "Đang có trong thư viện" });
  await expect(shelf.getByText("Attention Is All You Need")).toBeVisible();
  await expect(page.getByText("Old paper without PDF")).toHaveCount(0); // bai tai len khong lo ra ngoai
  await expect(page.getByRole("button", { name: "Đăng nhập bằng Google" })).toHaveCount(2);
});

test("library index: open the summary, read it, then go to the reading screen", async ({ page }) => {
  await login(page);
  await expect(page.getByRole("heading", { name: "Thư viện" })).toBeVisible();
  const old = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Old paper without PDF", exact: true }) });
  await old.getByRole("button", { name: "Tóm tắt" }).click();
  await expect(old.getByText("Bài này chưa có tóm tắt.")).toBeVisible();
  const att = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Attention Is All You Need", exact: true }) });
  await att.getByRole("button", { name: "Tóm tắt" }).click();
  await expect(att.getByRole("region").getByText(/dominant sequence transduction models/)).toBeVisible();
  await att.getByRole("link", { name: "Đọc bài này" }).click();
  await expect(page).toHaveURL(/\/p\/arxiv-1706\.03762$/);
});
