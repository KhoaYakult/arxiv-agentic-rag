import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

const PAPER = "/p/arxiv-1706.03762";
const ATT = "Attention Is All You Need";

const chatCol = (page: Page) => page.getByTestId("chat-column");
const pdfCol = (page: Page) => page.getByTestId("pdf-column");
const radio = (page: Page, name: string) => page.getByRole("radiogroup", { name: "Bố cục" }).getByRole("radio", { name });
const chatWidth = async (page: Page) => (await chatCol(page).boundingBox())!.width;

async function ask(page: Page, q = "Bản big đạt bao nhiêu BLEU?") {
  await page.getByLabel("Câu hỏi").fill(q);
  await page.keyboard.press("Enter");
  await expect(page.locator(".answer-prose strong")).toHaveText("41,0 BLEU");
}

test("reading header: back link, title, arXiv link, new chat; no sidebar", async ({ page }) => {
  await login(page, "alice", PAPER);
  await expect(page.getByRole("heading", { name: ATT })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Bài báo" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /thanh bên/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /arXiv/ })).toHaveAttribute("href", "https://arxiv.org/abs/1706.03762");
  await expect(page.getByRole("button", { name: "Cuộc trò chuyện mới" })).toBeVisible();
  await page.getByRole("link", { name: "Về thư viện" }).click();
  await expect(page).toHaveURL(/\/thu-vien$/);
});

test("layout switch: Chat, Cả hai and PDF change the visible columns", async ({ page }) => {
  await login(page, "alice", PAPER);
  await expect(radio(page, "Cả hai")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByLabel("Bản PDF")).toBeVisible();
  await expect(chatCol(page)).toHaveCSS("opacity", "1");
  await expect(pdfCol(page)).toHaveCSS("opacity", "1");

  await radio(page, "Chat").click();
  await expect(radio(page, "Chat")).toHaveAttribute("aria-checked", "true");
  await expect(pdfCol(page)).toHaveCSS("opacity", "0");
  await expect(pdfCol(page)).toHaveAttribute("aria-hidden", "true");
  await expect(page.getByRole("separator")).toHaveCount(0);
  await expect(page.getByLabel("Câu hỏi")).toBeVisible();
  // Chat 1 minh: cot chat chiem het be rong (chuyen dong flex-basis 420 ms).
  await expect.poll(() => chatWidth(page)).toBeGreaterThan(1300);

  await radio(page, "PDF").click();
  await expect(chatCol(page)).toHaveCSS("opacity", "0");
  await expect(chatCol(page)).toHaveAttribute("aria-hidden", "true");
  await expect(pdfCol(page)).toHaveCSS("opacity", "1");
  await expect(page.getByLabel("Bản PDF")).toBeVisible();
  await expect.poll(() => chatWidth(page)).toBeLessThan(2);

  await radio(page, "Cả hai").click();
  await expect(chatCol(page)).toHaveCSS("opacity", "1");
  await expect(pdfCol(page)).toHaveCSS("opacity", "1");
  await expect.poll(() => chatWidth(page)).toBeCloseTo(600, -1);
  await expect(page.getByRole("separator")).toBeVisible();
});

test("layout switch works with the arrow keys", async ({ page }) => {
  await login(page, "alice", PAPER);
  await radio(page, "Cả hai").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(radio(page, "Chat")).toHaveAttribute("aria-checked", "true");
  await expect(radio(page, "Chat")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(radio(page, "PDF")).toHaveAttribute("aria-checked", "true");
});

test("dragging the splitter by -200 px narrows the chat column", async ({ page }) => {
  await login(page, "alice", PAPER);
  const sep = page.getByRole("separator");
  await expect(sep).toBeVisible();
  await expect.poll(() => chatWidth(page)).toBeCloseTo(600, -1);
  const before = Number(await sep.getAttribute("aria-valuenow"));
  expect(before).toBe(600);
  const w0 = await chatWidth(page);
  const b = (await sep.boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 100, y, { steps: 5 });
  await page.mouse.move(x - 200, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => chatWidth(page)).toBeLessThan(w0 - 150);
  const after = Number(await sep.getAttribute("aria-valuenow"));
  expect(after).toBeLessThan(before);
  expect(after).toBeGreaterThanOrEqual(360);
  // Luu vao localStorage (so thich giao dien), nap lai trang van giu.
  await page.reload();
  await expect(page.getByRole("separator")).toHaveAttribute("aria-valuenow", String(after));
});

test("splitter: keyboard steps, limits and double-click reset", async ({ page }) => {
  await login(page, "alice", PAPER);
  const sep = page.getByRole("separator");
  await sep.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(sep).toHaveAttribute("aria-valuenow", "576");
  await page.keyboard.press("Shift+ArrowRight");
  await expect(sep).toHaveAttribute("aria-valuenow", "672");
  for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowLeft");
  await expect(sep).toHaveAttribute("aria-valuenow", "360"); // chat toi thieu 360 px
  await sep.dblclick();
  await expect(sep).toHaveAttribute("aria-valuenow", "600");
});

test("citation chip in Chat mode switches to Cả hai and opens the cited page", async ({ page }) => {
  await login(page, "alice", PAPER);
  await radio(page, "Chat").click();
  await ask(page);
  await page.locator(".answer-prose").getByRole("button", { name: /tr\. 2/ }).click();
  await expect(radio(page, "Cả hai")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByLabel("Bản PDF")).toBeVisible();
  await expect(page.getByText(/tr\. 2 \/ 2/)).toBeVisible();
  await expect(page.locator("mark.pdf-mark").first()).toBeVisible({ timeout: 15_000 });
});

test("chosen layout survives a reload", async ({ page }) => {
  await login(page, "alice", PAPER);
  await radio(page, "PDF").click();
  await expect(radio(page, "PDF")).toHaveAttribute("aria-checked", "true");
  await page.reload();
  await expect(radio(page, "PDF")).toHaveAttribute("aria-checked", "true");
  await expect(chatCol(page)).toHaveCSS("opacity", "0");
});

test("narrow window: no Cả hai; PDF opens full screen and closes back to the chat", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await login(page, "alice", PAPER);
  await expect(radio(page, "Cả hai")).toHaveCount(0);
  await expect(page.getByRole("separator")).toHaveCount(0);
  await radio(page, "PDF").click();
  await expect(page.getByLabel("Bản PDF")).toBeVisible();
  await page.getByRole("button", { name: "Đóng PDF" }).click();
  await expect(page.getByLabel("Bản PDF")).toHaveCount(0);
  await expect(radio(page, "Chat")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByLabel("Câu hỏi")).toBeVisible();
});

test("paper without a PDF: no layout switch; chip shows the no-PDF message and closing returns to the chat", async ({ page }) => {
  await login(page, "alice", "/p/old-paper");
  await expect(page.getByRole("heading", { name: "Old paper without PDF" })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Bố cục" })).toHaveCount(0);
  await ask(page, "Bài này nói gì vậy?");
  await page.locator(".answer-prose").getByRole("button", { name: /tr\. 2/ }).click();
  await expect(page.getByLabel("Bản PDF").getByText("Bài này không có bản PDF gốc.")).toBeVisible();
  await page.getByRole("button", { name: "Đóng PDF" }).click();
  await expect(page.getByLabel("Bản PDF")).toHaveCount(0);
  await expect(page.getByLabel("Câu hỏi")).toBeVisible();
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("landing -> library -> reading works without errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Hỏi bằng tiếng Việt.");
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    await login(page);
    const att = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: ATT, exact: true }) });
    await att.getByRole("button", { name: "Tóm tắt" }).click();
    await expect(att.getByRole("region").getByText(/dominant sequence transduction models/)).toBeVisible();
    await att.getByRole("link", { name: "Đọc bài này" }).click();
    await expect(page).toHaveURL(/\/p\/arxiv-1706\.03762$/);
    await expect(page.getByLabel("Bản PDF")).toBeVisible();
    await radio(page, "Chat").click();
    await expect(pdfCol(page)).toHaveCSS("opacity", "0");
    await radio(page, "Cả hai").click();
    await expect(pdfCol(page)).toHaveCSS("opacity", "1");
    await ask(page);
    expect(errors).toEqual([]);
  });
});
