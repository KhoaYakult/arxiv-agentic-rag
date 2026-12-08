import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("chua dang nhap: trang trong app ve trang gioi thieu kem next", async ({ page }) => {
  await page.goto("/p/arxiv-1706.03762");
  await expect(page).toHaveURL(/\/\?next=%2Fp%2Farxiv-1706.03762/);
  await expect(page.getByRole("button", { name: "Đăng nhập bằng Google" }).first()).toBeVisible();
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
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  try {
    const a = await ctxA.newPage();
    await login(a, "alice", "/p/arxiv-1706.03762");
    await a.getByLabel("Câu hỏi").fill("Câu hỏi riêng của Alice?");
    await a.keyboard.press("Enter");
    await expect(a.getByText("41,0 BLEU")).toBeVisible();

    const b = await ctxB.newPage();
    // Dang ky cho phan hoi cua GET conversation TRUOC khi vao trang, de chac chat cua Bob da tai xong.
    const loaded = b.waitForResponse(
      (r) => r.url().includes("/api/papers/arxiv-1706.03762/conversation") && r.request().method() === "GET",
    );
    await login(b, "bob", "/p/arxiv-1706.03762");
    const res = await loaded;
    expect(res.status()).toBe(200);
    const conv = await res.json();
    expect(conv.messages).toEqual([]);
    expect(JSON.stringify(conv)).not.toContain("Alice");
    await expect(b.getByText("Câu hỏi riêng của Alice?")).toHaveCount(0);

    // Dau hieu duong: Bob hoi cau rieng, thay tra loi cua minh, cau cua Alice van khong co.
    await b.getByLabel("Câu hỏi").fill("Câu hỏi riêng của Bob?");
    await b.keyboard.press("Enter");
    await expect(b.getByText("41,0 BLEU")).toBeVisible();
    await expect(b.getByText("Câu hỏi riêng của Bob?").and(b.locator(".bg-user-bubble"))).toHaveCount(1);
    await expect(b.getByText("Câu hỏi riêng của Alice?")).toHaveCount(0);
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});

test("thread cua nguoi khac -> 404 not_found", async ({ browser }) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  try {
    const a = await ctxA.newPage();
    await login(a, "alice", "/p/arxiv-1706.03762");
    const first = await a.request.post("/api/ask", { data: { question: "Câu của Alice?", paper_id: "arxiv-1706.03762" } });
    expect(first.status()).toBe(200);
    const aliceThread = (await first.json()).thread_id as string;

    const b = await ctxB.newPage();
    await login(b, "bob", "/p/arxiv-1706.03762");
    // Bob dua thread_id cua Alice (UUID hop le) -> API khong nhan, web doi thanh not_found.
    const r = await b.request.post("/api/ask", {
      data: { question: "Câu của Bob?", paper_id: "arxiv-1706.03762", thread_id: aliceThread },
    });
    expect(r.status()).toBe(404);
    expect((await r.json()).error.code).toBe("not_found");
    // Alice van dung duoc thread cua minh.
    const again = await a.request.post("/api/ask", {
      data: { question: "Câu thứ hai của Alice?", paper_id: "arxiv-1706.03762", thread_id: aliceThread },
    });
    expect(again.status()).toBe(200);
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});

test("dong nguoi -> thong bao rieng", async ({ page }) => {
  await login(page, "bob", "/p/arxiv-1706.03762");
  await page.getByLabel("Câu hỏi").fill("Lúc đông người thì sao?");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Đang có nhiều người hỏi cùng lúc, thử lại sau khoảng 1 phút.")).toBeVisible();
});

test("bai cua nguoi khac: khong co nut xoa, bai cua minh thi co", async ({ page }) => {
  const attRow = () => page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Attention Is All You Need", exact: true }) });
  await login(page, "bob");
  await attRow().getByRole("button", { name: "Tóm tắt" }).click();
  await expect(attRow().getByRole("link", { name: "Đọc bài này" })).toBeVisible(); // vung tom tat da mo
  await expect(attRow().getByRole("button", { name: "Xoá bài" })).toHaveCount(0);
  // Doi chung: bai do la cua Alice nen Alice thay nut.
  await login(page, "alice");
  await attRow().getByRole("button", { name: "Tóm tắt" }).click();
  await expect(attRow().getByRole("button", { name: "Xoá bài" })).toBeVisible();
});
