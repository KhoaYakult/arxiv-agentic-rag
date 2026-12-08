import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("ask, see chips, hover quote, open PDF at the cited page with highlight", async ({ page, isMobile }) => {
  await login(page, "alice", "/p/arxiv-1706.03762");
  await page.getByLabel("Câu hỏi").fill("Bản big đạt bao nhiêu BLEU?");
  await page.keyboard.press("Enter");
  await expect(page.locator(".answer-prose strong")).toHaveText("41,0 BLEU");
  await expect(page.getByText("Đã đọc 2 đoạn · viết lại câu hỏi 1 lần")).toBeVisible();
  await expect(page.getByText("[9]")).toHaveCount(0);
  const chip = page.locator(".answer-prose").getByRole("button", { name: /tr\. 2/ });
  if (isMobile) {
    await chip.click();
    await expect(page.getByText("6 Results · trang 2")).toBeVisible();
    await page.getByRole("button", { name: "Mở trang 2" }).click();
  } else {
    await chip.hover();
    await expect(page.getByText("Mở trang 2 →")).toBeVisible();
    await chip.click();
  }
  await expect(page.getByLabel("Bản PDF")).toBeVisible();
  await expect(page.getByText(/tr\. 2 \/ 2/)).toBeVisible();
  await expect(page.locator("mark.pdf-mark").first()).toBeVisible({ timeout: 15_000 });
});

test("reload keeps the conversation (stored on the server)", async ({ page }) => {
  await login(page, "alice", "/p/arxiv-1706.03762");
  await page.getByLabel("Câu hỏi").fill("Câu hỏi để tải lại trang?");
  await page.keyboard.press("Enter");
  await expect(page.locator(".answer-prose strong")).toHaveText("41,0 BLEU");
  await page.reload();
  await expect(page.getByText("Câu hỏi để tải lại trang?").and(page.locator(".bg-user-bubble"))).toHaveCount(1);
  await expect(page.locator(".answer-prose strong")).toHaveText("41,0 BLEU");
  await expect(page.locator(".answer-prose").getByRole("button", { name: /tr\. 2/ })).toBeVisible();
});

test("ask quota used up locks the composer, and the API answers ask_quota", async ({ page }) => {
  await login(page, "alice", "/p/arxiv-1706.03762");
  const box = page.getByLabel("Câu hỏi");
  for (let i = 1; i <= 10; i++) {
    await box.fill(`Câu số ${i}?`);
    await page.keyboard.press("Enter");
    await expect(page.locator(".answer-prose")).toHaveCount(i);
  }
  // Het luot: o nhap khoa lai kem thong bao (me.quota.asks_left = 0 sau lan hoi cuoi).
  await expect(page.getByText("Bạn đã dùng hết 10 câu hỏi hôm nay. Lượt mới có lúc 0 giờ.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Gửi" })).toBeDisabled();
  // Server van chan neu client bo qua khoa (429 ask_quota -> thong bao rieng).
  const r = await page.request.post("/api/ask", { data: { question: "Câu thứ mười một?", paper_id: "arxiv-1706.03762" } });
  expect(r.status()).toBe(429);
  expect((await r.json()).error.code).toBe("ask_quota");
});

test("HTML in answers never executes", async ({ page }) => {
  await login(page, "alice", "/p/arxiv-1706.03762");
  await page.getByLabel("Câu hỏi").fill("thử xss nhé");
  await page.keyboard.press("Enter");
  await expect(page.locator(".answer-prose strong")).toHaveText("an toàn");
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  await expect(page.locator(".answer-prose script, .answer-prose img")).toHaveCount(0);
});

test("IME composition Enter does not send", async ({ page }) => {
  await login(page, "alice", "/p/arxiv-1706.03762");
  const box = page.getByLabel("Câu hỏi");
  await box.fill("Bài này nói gì");
  await box.dispatchEvent("keydown", { key: "Enter", isComposing: true, keyCode: 229 });
  await expect(page.getByText("Bài này nói gì").and(page.locator(".bg-user-bubble"))).toHaveCount(0);
  await expect(box).toHaveValue("Bài này nói gì");
  // Doi chung: Enter that su (khong IME) van gui duoc -> bong bong nguoi dung xuat hien.
  await page.keyboard.press("Enter");
  await expect(page.getByText("Bài này nói gì").and(page.locator(".bg-user-bubble"))).toHaveCount(1);
});

test("stop cancels a slow answer", async ({ page }) => {
  await login(page, "alice", "/p/arxiv-1706.03762");
  await page.getByLabel("Câu hỏi").fill("trả lời chậm thôi");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Đang tìm và đọc các đoạn liên quan trong bài…")).toBeVisible();
  await page.getByRole("button", { name: "Dừng" }).click();
  await expect(page.getByText("Đã dừng.")).toBeVisible();
  // Cho qua han mock tra loi (4 giay): ket qua cu khong duoc hien sau khi da Dung.
  await page.waitForTimeout(4500);
  await expect(page.locator(".answer-prose")).toHaveCount(0);
});

test("429 shows the quota message and keeps the question in the composer", async ({ page }) => {
  await login(page, "alice", "/p/arxiv-1706.03762");
  await page.getByLabel("Câu hỏi").fill("gây lỗi quota đi");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Dịch vụ AI đang quá tải hoặc đã hết lượt miễn phí. Hãy thử lại sau ít phút; nếu vẫn lỗi, lượt miễn phí sẽ được cấp lại vào khoảng 14–15 giờ chiều.")).toBeVisible();
  await expect(page.getByLabel("Câu hỏi")).toHaveValue("gây lỗi quota đi");
});

test("paper with PDF shows the layout switch (positive control); PDF opens from it", async ({ page, isMobile }) => {
  await login(page, "alice", "/p/arxiv-1706.03762");
  await expect(page.getByRole("heading", { name: /Attention Is All You Need/ })).toBeVisible();
  const group = page.getByRole("radiogroup", { name: "Bố cục" });
  await expect(group).toBeVisible();
  if (isMobile) {
    // Man hep: chi Chat / PDF, PDF che toan man hinh.
    await expect(group.getByRole("radio")).toHaveCount(2);
    await group.getByRole("radio", { name: "PDF" }).click();
    await expect(page.getByLabel("Bản PDF")).toBeVisible();
    await page.getByRole("button", { name: "Đóng PDF" }).click();
    await expect(page.getByLabel("Bản PDF")).toHaveCount(0);
  } else {
    await expect(group.getByRole("radio")).toHaveCount(3);
    await expect(page.getByLabel("Bản PDF")).toBeVisible(); // mac dinh "Cả hai"
  }
});

test("paper without PDF: no layout switch, chip says no PDF", async ({ page, isMobile }) => {
  await login(page, "alice", "/p/old-paper");
  // Cong tac chi an khi paper tai xong -> doi tieu de truoc, neu khong count 0 se dung sai ngay lap tuc.
  await expect(page.getByRole("heading", { name: /Old paper without PDF/ })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Bố cục" })).toHaveCount(0);
  await page.getByLabel("Câu hỏi").fill("Bài này nói gì vậy?");
  await page.keyboard.press("Enter");
  await page.locator(".answer-prose").getByRole("button", { name: /tr\. 2/ }).click();
  // Mobile: sheet luon co nut mo (has_pdf co the chua kip cap nhat) -> bam xong panel moi bao khong co PDF.
  if (isMobile) await page.getByRole("button", { name: "Mở trang 2" }).click();
  await expect(page.getByLabel("Bản PDF").getByText("Bài này không có bản PDF gốc.")).toBeVisible();
});
