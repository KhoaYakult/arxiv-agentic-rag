// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Conversation, Me } from "@/lib/types";

// scrollIntoView khong co trong jsdom
Element.prototype.scrollIntoView = vi.fn();

const h = vi.hoisted(() => ({
  conversation: vi.fn(),
  newConversation: vi.fn(),
  ask: vi.fn(),
  me: null as unknown,
}));

vi.mock("@/lib/client-api", () => ({
  ApiCallError: class extends Error {},
  api: { conversation: h.conversation, newConversation: h.newConversation, ask: h.ask },
}));
vi.mock("@/components/app-shell", () => ({ useShell: () => ({ openSidebar: () => {}, sidebarCollapsed: false }) }));
vi.mock("@/components/me-context", () => ({ useMe: () => ({ me: h.me, refresh: async () => {} }) }));
const PAPERS = {
  papers: [
    { paper_id: "p1", title: "Bài thử", num_chunks: 3, has_pdf: false, can_delete: false },
    { paper_id: "p2", title: "Bài thứ hai", num_chunks: 3, has_pdf: false, can_delete: false },
  ],
  loaded: true,
  error: null,
};
vi.mock("@/components/papers-context", () => ({ usePapers: () => PAPERS }));
vi.mock("@/components/pdf-area", () => ({ PdfPanel: () => null }));
vi.mock("@/components/pdf-sheet", () => ({ PdfSheet: () => null }));
vi.mock("@/components/library-error", () => ({ LibraryError: () => null }));

import { PaperView } from "@/components/paper-view";

const me = (left: number | null): Me => ({
  email: "a@x.com", name: null, avatar_url: null, is_admin: false,
  quota: { asks_left: left, asks_limit: 10, ingests_left: 1, ingests_limit: 1, resets_at: "2026-12-06T00:00:00+07:00" },
});
const EMPTY: Conversation = { thread_id: null, messages: [] };
const SUGGESTION = "Bài báo này giải quyết vấn đề gì?";
const ANSWER = { answer: "Trả lời.", thread_id: "T-ASK", grade: "yes", rewrite_count: 0, sources: [] };

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  h.conversation.mockReset();
  h.newConversation.mockReset();
  h.ask.mockReset();
  h.me = me(10);
});

describe("PaperView: tai hoi thoai that bai", () => {
  it("khoa o nhap + goi y, hien Thu lai; bam Thu lai tai duoc thi mo lai", async () => {
    h.conversation
      .mockRejectedValueOnce(Object.assign(new Error("Không kết nối được máy chủ."), { code: "backend_down" }))
      .mockResolvedValueOnce({
        thread_id: "T1",
        messages: [
          { id: 1, role: "user", content: "Hỏi gì đó", sources: [], created_at: "2026-12-05T01:00:00Z" },
          { id: 2, role: "assistant", content: "Đã trả lời trước đó.", sources: [], created_at: "2026-12-05T01:00:05Z" },
        ],
      } satisfies Conversation);
    render(<PaperView paperId="p1" />);

    const retry = await screen.findByRole("button", { name: "Thử lại" });
    expect(retry.className).toContain("min-h-11"); // >= 44 px tren mobile
    expect(screen.getByRole("textbox")).toBeDisabled();
    expect(screen.getByRole("button", { name: SUGGESTION })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: SUGGESTION }));
    expect(h.ask).not.toHaveBeenCalled();

    fireEvent.click(retry);
    expect(await screen.findByText("Đã trả lời trước đó.")).toBeInTheDocument();
    expect(h.conversation).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Thử lại" })).toBeNull();
    expect(screen.getByRole("textbox")).toBeEnabled();
  });

  it("Thu lai that bai lan nua: van khoa va van hien Thu lai", async () => {
    h.conversation.mockRejectedValue(Object.assign(new Error("Máy chủ lỗi."), { code: "server_error" }));
    render(<PaperView paperId="p1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Thử lại" }));
    await waitFor(() => expect(h.conversation).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "Thử lại" })).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toBeDisabled();
  });

  it("ket qua Thu lai cua bai cu bi bo khi da chuyen sang bai khac (#29)", async () => {
    h.conversation.mockRejectedValueOnce(Object.assign(new Error("loi"), { code: "backend_down" }));
    const late = deferred<Conversation>();
    h.conversation.mockReturnValueOnce(late.promise);
    const { rerender } = render(<PaperView paperId="p1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Thử lại" }));
    h.conversation.mockResolvedValueOnce(EMPTY);
    rerender(<PaperView paperId="p2" />); // doi bai: khoa client moi
    await screen.findByRole("button", { name: SUGGESTION });
    await act(async () => late.resolve({
      thread_id: "OLD",
      messages: [{ id: 9, role: "assistant", content: "Tin cu cua bai truoc.", sources: [], created_at: "2026-12-05T01:00:05Z" }],
    }));
    expect(screen.queryByText("Tin cu cua bai truoc.")).toBeNull();
  });
});

describe("PaperView: goi y", () => {
  it("het luot hom nay: nut goi y bi khoa nhu o nhap", async () => {
    h.me = me(0);
    h.conversation.mockResolvedValue(EMPTY);
    render(<PaperView paperId="p1" />);
    expect(await screen.findByRole("button", { name: SUGGESTION })).toBeDisabled();
  });

  it("con luot: bam goi y gui cau hoi", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    h.ask.mockResolvedValue(ANSWER);
    render(<PaperView paperId="p1" />);
    fireEvent.click(await screen.findByRole("button", { name: SUGGESTION }));
    await waitFor(() => expect(h.ask).toHaveBeenCalledTimes(1));
    expect(h.ask.mock.calls[0][0]).toMatchObject({ question: SUGGESTION, paper_id: "p1", thread_id: null });
  });
});

describe("PaperView: cuoc tro chuyen moi", () => {
  it("tra loi POST /conversation den tre khong de len thread da tao boi /ask nhanh hon", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    const post = deferred<{ thread_id: string }>();
    h.newConversation.mockReturnValue(post.promise);
    h.ask.mockResolvedValue(ANSWER);
    render(<PaperView paperId="p1" />);
    await screen.findByRole("button", { name: SUGGESTION });

    fireEvent.click(screen.getByRole("button", { name: "Cuộc trò chuyện mới" }));
    fireEvent.click(await screen.findByRole("button", { name: SUGGESTION })); // /ask tao thread T-ASK
    await screen.findByText("Trả lời.");
    await act(async () => post.resolve({ thread_id: "T-LATE" })); // POST ve sau

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Câu hỏi thứ hai?" } });
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);
    await waitFor(() => expect(h.ask).toHaveBeenCalledTimes(2));
    expect(h.ask.mock.calls[1][0].thread_id).toBe("T-ASK");
  });

  it("POST ve truoc /ask: thread tu POST duoc dung", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    h.newConversation.mockResolvedValue({ thread_id: "T-NEW" });
    h.ask.mockResolvedValue(ANSWER);
    render(<PaperView paperId="p1" />);
    await screen.findByRole("button", { name: SUGGESTION });
    fireEvent.click(screen.getByRole("button", { name: "Cuộc trò chuyện mới" }));
    await waitFor(() => expect(h.newConversation).toHaveBeenCalled());
    await act(async () => {});
    fireEvent.click(await screen.findByRole("button", { name: SUGGESTION }));
    await waitFor(() => expect(h.ask).toHaveBeenCalled());
    expect(h.ask.mock.calls[0][0].thread_id).toBe("T-NEW");
  });
});

describe("PaperView: duong ve thu vien", () => {
  it("thanh tieu de co link ve /thu-vien, thay duoc o moi kich thuoc", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    render(<PaperView paperId="p1" />);
    const back = screen.getByRole("link", { name: "Về thư viện" });
    expect(back).toHaveAttribute("href", "/thu-vien");
    expect(back.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });
});

