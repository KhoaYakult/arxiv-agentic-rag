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
  mobile: false,
}));
vi.mock("@/lib/use-is-mobile", () => ({ useIsMobile: () => h.mobile, useIsNarrow: () => h.mobile }));

vi.mock("@/lib/client-api", () => ({
  ApiCallError: class extends Error {},
  api: { conversation: h.conversation, newConversation: h.newConversation, ask: h.ask },
}));
vi.mock("@/components/account-menu", () => ({ AccountMenu: () => <div data-testid="account-menu" /> }));
// ReadingLayout that khong can do kich thuoc: lo che do + chieu rong qua data-attribute, van render ca hai cot.
vi.mock("@/components/reading-layout", () => ({
  ReadingLayout: ({ mode, chatWidth, onChatWidth, chat, pdf, animate }: {
    mode: string; chatWidth: number; onChatWidth: (w: number) => void; chat: React.ReactNode; pdf: React.ReactNode; animate?: boolean;
  }) => (
    <div data-testid="reading-layout" data-mode={mode} data-width={chatWidth} data-animate={String(animate)}>
      <button onClick={() => onChatWidth(700)}>set-width-700</button>
      {chat}
      {pdf}
    </div>
  ),
}));
vi.mock("@/components/me-context", () => ({ useMe: () => ({ me: h.me, refresh: async () => {} }) }));
const PAPERS = {
  papers: [
    { paper_id: "p1", title: "Bài thử", num_chunks: 3, has_pdf: false, can_delete: false },
    { paper_id: "p2", title: "Bài thứ hai", num_chunks: 3, has_pdf: false, can_delete: false },
    { paper_id: "arxiv-1706.03762", title: "Attention Is All You Need", num_chunks: 9, has_pdf: true, can_delete: false, arxiv_id: "1706.03762" },
  ],
  loaded: true,
  error: null,
};
let papersCtx: { papers: unknown[]; loaded: boolean; error: string | null } = PAPERS;
vi.mock("@/components/papers-context", () => ({ usePapers: () => papersCtx }));
vi.mock("@/components/pdf-area", () => ({
  PdfPanel: ({ embedded, fullscreen, onClose }: { embedded?: boolean; fullscreen?: boolean; onClose?: () => void }) => (
    <div data-testid="pdf-panel" data-embedded={String(!!embedded)} data-fullscreen={String(!!fullscreen)}>
      {onClose && <button onClick={onClose}>dong-pdf</button>}
    </div>
  ),
}));
vi.mock("@/components/pdf-sheet", () => ({
  PdfSheet: ({ refItem, onOpenPdf }: { refItem: unknown; onOpenPdf: () => void }) =>
    refItem ? <button onClick={onOpenPdf}>sheet-open-pdf</button> : null,
}));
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
  window.localStorage.clear();
  papersCtx = PAPERS;
  h.mobile = false;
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


const SRC = { chunk_id: "c1", section: "6.1 Machine Translation", content_preview: "28.4 BLEU", text: "establishing a new state-of-the-art BLEU score of 28.4", page_num: 8 };
const WITH_CITATION: Conversation = {
  thread_id: "T1",
  messages: [
    { id: 1, role: "user", content: "BLEU?", sources: [], created_at: "2026-12-05T01:00:00Z" },
    { id: 2, role: "assistant", content: "Đạt 28.4 BLEU [1].", sources: [SRC], created_at: "2026-12-05T01:00:05Z" },
  ],
};
const LAYOUT_KEY = "pl.reading.v1";

describe("PaperView: thanh tieu de man doc", () => {
  it("co link '← Thu vien' ve /thu-vien, nut cuoc tro chuyen moi va menu tai khoan", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    render(<PaperView paperId="p1" />);
    const back = screen.getByRole("link", { name: "Về thư viện" });
    expect(back).toHaveAttribute("href", "/thu-vien");
    expect(back).toHaveTextContent("Thư viện");
    expect(screen.getByRole("button", { name: "Cuộc trò chuyện mới" })).toBeInTheDocument();
    expect(screen.getByTestId("account-menu")).toBeInTheDocument();
    await screen.findByRole("button", { name: SUGGESTION });
  });

  it("bai khong co PDF: khong co cong tac bo cuc, luon che do chat", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    render(<PaperView paperId="p1" />);
    await screen.findByRole("button", { name: SUGGESTION });
    expect(screen.queryByRole("radiogroup", { name: "Bố cục" })).toBeNull();
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-mode", "chat");
  });

  it("bai co PDF: co cong tac bo cuc, mac dinh Ca hai; link arXiv", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    render(<PaperView paperId="arxiv-1706.03762" />);
    await screen.findByRole("button", { name: SUGGESTION });
    expect(screen.getByRole("radiogroup", { name: "Bố cục" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Cả hai" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-mode", "both");
    const arxiv = screen.getByRole("link", { name: /arXiv/ });
    expect(arxiv).toHaveAttribute("href", "https://arxiv.org/abs/1706.03762");
    expect(arxiv).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("doi bo cuc luu vao localStorage (pl.reading.v1); doc lai khi mo bai", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify({ mode: "pdf", chatWidth: 480 }));
    render(<PaperView paperId="arxiv-1706.03762" />);
    await screen.findByRole("button", { name: SUGGESTION });
    await waitFor(() => expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-mode", "pdf"));
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-width", "480");
    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-mode", "chat");
    expect(JSON.parse(window.localStorage.getItem(LAYOUT_KEY)!)).toEqual({ mode: "chat", chatWidth: 480 });
    fireEvent.click(screen.getByText("set-width-700"));
    expect(JSON.parse(window.localStorage.getItem(LAYOUT_KEY)!)).toEqual({ mode: "chat", chatWidth: 700 });
  });

  it("gia tri luu hong -> mac dinh both/600, khong lam hong man hinh", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    window.localStorage.setItem(LAYOUT_KEY, "{{not json");
    render(<PaperView paperId="arxiv-1706.03762" />);
    await screen.findByRole("button", { name: SUGGESTION });
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-mode", "both");
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-width", "600");
  });

  it("bam chip trich dan khi dang o che do Chat: chuyen sang Ca hai", async () => {
    h.conversation.mockResolvedValue(WITH_CITATION);
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify({ mode: "chat", chatWidth: 600 }));
    render(<PaperView paperId="arxiv-1706.03762" />);
    await screen.findByText(/Đạt 28.4 BLEU/);
    await waitFor(() => expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-mode", "chat"));
    fireEvent.click(screen.getByRole("button", { name: /Nguồn tr\. 8, mục/ }));
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-mode", "both");
    expect(JSON.parse(window.localStorage.getItem(LAYOUT_KEY)!).mode).toBe("both");
  });

  it("bam chip o bai khong co co has_pdf (co the cu): mo panel PDF che man hinh, dong thi ve chat", async () => {
    h.conversation.mockResolvedValue(WITH_CITATION);
    render(<PaperView paperId="p1" />);
    await screen.findByText(/Đạt 28.4 BLEU/);
    expect(screen.queryByTestId("pdf-panel")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Nguồn tr\. 8, mục/ }));
    const panel = screen.getByTestId("pdf-panel");
    expect(panel).toHaveAttribute("data-fullscreen", "true");
    expect(panel).toHaveAttribute("data-embedded", "false");
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-mode", "chat"); // khong co cong tac bo cuc
    expect(screen.queryByRole("radiogroup", { name: "Bố cục" })).toBeNull();
    fireEvent.click(screen.getByText("dong-pdf"));
    expect(screen.queryByTestId("pdf-panel")).toBeNull();
  });

  it("mobile: nut mo PDF trong sheet mo panel ke ca khi has_pdf false", async () => {
    h.mobile = true;
    h.conversation.mockResolvedValue(WITH_CITATION);
    render(<PaperView paperId="p1" />);
    await screen.findByText(/Đạt 28.4 BLEU/);
    fireEvent.click(screen.getByRole("button", { name: /Nguồn tr\. 8, mục/ })); // mobile: mo sheet truoc
    expect(screen.queryByTestId("pdf-panel")).toBeNull();
    fireEvent.click(screen.getByText("sheet-open-pdf"));
    expect(screen.getByTestId("pdf-panel")).toHaveAttribute("data-fullscreen", "true");
  });

  it("bo cuc da luu (chat): khong chuyen dong luc tai trang, chuyen dong chi bat sau do", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify({ mode: "chat", chatWidth: 600 }));
    render(<PaperView paperId="arxiv-1706.03762" />);
    const layout = screen.getByTestId("reading-layout");
    expect(layout).toHaveAttribute("data-mode", "chat");
    expect(layout).toHaveAttribute("data-animate", "false");
    await waitFor(() => expect(layout).toHaveAttribute("data-animate", "true"));
    expect(layout).toHaveAttribute("data-mode", "chat");
  });
});

describe("PaperView: danh sach bai chua tai xong (khong nhay bo cuc)", () => {
  const PENDING = { papers: [] as unknown[], loaded: false, error: null as string | null };

  it("chua tai papers + bo cuc luu 'both': ReadingLayout nhan 'both', animate false; tai xong co PDF thi giu 'both' va bat animate", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    papersCtx = PENDING;
    const { rerender } = render(<PaperView paperId="arxiv-1706.03762" />);
    const layout = screen.getByTestId("reading-layout");
    expect(layout).toHaveAttribute("data-mode", "both");
    expect(layout).toHaveAttribute("data-animate", "false");
    // cot PDF chi la khoang trong: chua mount PdfPanel
    expect(screen.queryByTestId("pdf-panel")).toBeNull();
    // du da hydrate xong, animate van tat chung nao papers chua tai
    await act(async () => {
      await new Promise((r) => setTimeout(r, 120));
    });
    expect(layout).toHaveAttribute("data-animate", "false");
    expect(layout).toHaveAttribute("data-mode", "both");

    papersCtx = PAPERS;
    rerender(<PaperView paperId="arxiv-1706.03762" />);
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-mode", "both");
    await waitFor(() => expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-animate", "true"));
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-mode", "both");
    expect(screen.getByTestId("pdf-panel")).toBeInTheDocument();
  });

  it("chua tai papers: giu cho trong cho cong tac bo cuc (an, khong focus duoc)", () => {
    h.conversation.mockResolvedValue(EMPTY);
    papersCtx = PENDING;
    render(<PaperView paperId="arxiv-1706.03762" />);
    expect(screen.queryByRole("radiogroup", { name: "Bố cục" })).toBeNull();
    const ph = screen.getByTestId("layout-switch-placeholder");
    expect(ph).toHaveAttribute("aria-hidden", "true");
    expect(ph).toHaveAttribute("inert");
    expect(ph.className).toContain("invisible");
  });

  it("tai xong ma bai khong co PDF: roi ve 'chat' va khong chuyen dong", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    papersCtx = PENDING;
    const { rerender } = render(<PaperView paperId="p1" />);
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-mode", "both");
    papersCtx = PAPERS;
    rerender(<PaperView paperId="p1" />);
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-mode", "chat");
    expect(screen.getByTestId("reading-layout")).toHaveAttribute("data-animate", "false");
    expect(screen.queryByTestId("layout-switch-placeholder")).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Bố cục" })).toBeNull();
  });

  it("loi tai papers khong bi coi la 'da xoa' (#35)", () => {
    h.conversation.mockResolvedValue(EMPTY);
    papersCtx = { papers: [], loaded: false, error: "mang loi" };
    render(<PaperView paperId="p1" />);
    expect(screen.getByText("Chưa mở được bài báo")).toBeInTheDocument();
    expect(screen.queryByText("Không tìm thấy bài báo")).toBeNull();
  });
});

describe("PaperView: landmark", () => {
  it("man rong: dung 1 the <main> (khung chat)", async () => {
    h.conversation.mockResolvedValue(EMPTY);
    render(<PaperView paperId="arxiv-1706.03762" />);
    await screen.findByRole("button", { name: SUGGESTION });
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });
  it("man hep: dung 1 the <main>", async () => {
    h.mobile = true;
    h.conversation.mockResolvedValue(EMPTY);
    render(<PaperView paperId="p1" />);
    await screen.findByRole("button", { name: SUGGESTION });
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });
});
