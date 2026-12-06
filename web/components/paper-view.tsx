"use client";

import { ArrowLeft, FileText, Menu, SquarePen } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useShell } from "@/components/app-shell";
import { AssistantMessage, UserMessage } from "@/components/message";
import { Composer } from "@/components/composer";
import { LibraryError } from "@/components/library-error";
import { PdfPanel } from "@/components/pdf-area";
import { PdfSheet } from "@/components/pdf-sheet";
import { useMe } from "@/components/me-context";
import { usePapers } from "@/components/papers-context";
import { Thinking } from "@/components/thinking";
import { ApiCallError, api } from "@/lib/client-api";
import { hadLegacyHistory, toChatMessages, type ChatMessage } from "@/lib/chat-types";
import type { CitationRef } from "@/lib/citations";
import { useIsMobile, useIsNarrow } from "@/lib/use-is-mobile";
import { checkQuestion } from "@/lib/validate";

export interface PdfTarget {
  page: number;
  quote: string;
  section: string;
  token: number;
}

const SUGGESTIONS = [
  "Bài báo này giải quyết vấn đề gì?",
  "Phương pháp chính hoạt động như thế nào?",
  "Kết quả thực nghiệm quan trọng nhất là gì?",
];

interface ChatState {
  key: string; // khoa phia client cua cuoc dang hien (chong tra loi cu, #29)
  threadId: string | null; // null = chua co thread, /ask lan dau se tao
  messages: ChatMessage[];
}

const uid = () => crypto.randomUUID();
// Boc Date.now de lint react-hooks/purity khong nham la goi luc render (chi goi trong handler).
const now = () => Date.now();

// Chunk khong co so trang: mo PDF o trang 1 nhung KHONG to sang (quote rong) va khong hien banner "khong tim thay".
function pdfTargetFor(source: CitationRef["source"]): PdfTarget {
  const hasPage = source.page_num != null;
  return {
    page: source.page_num ?? 1,
    quote: hasPage ? source.text || source.content_preview : "",
    section: source.section,
    token: now(),
  };
}

export function PaperView({ paperId }: { paperId: string }) {
  const { papers, loaded, error } = usePapers();
  const { me, refresh: refreshMe } = useMe();
  const { openSidebar, sidebarCollapsed } = useShell();
  const paper = papers.find((p) => p.paper_id === paperId);
  const [chat, setChat] = useState<ChatState | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<{ startedAt: number } | null>(null);
  const [pdfTarget, setPdfTarget] = useState<PdfTarget | null>(null);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [sheetRef, setSheetRef] = useState<CitationRef | null>(null);
  const mobile = useIsMobile();
  const narrow = useIsNarrow();
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [legacyNotice, setLegacyNotice] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // keyRef = khoa client cua cuoc tro chuyen DANG HIEN (dong bo, khong cho render). Ket qua /ask
  // hoac ket qua tai hoi thoai chi duoc ap dung neu khoa luc gui van la khoa hien tai (#29).
  // Khong so voi thread_id vi thread_id la null truoc cau tra loi dau tien.
  const keyRef = useRef<string | null>(null);

  // Tai hoi thoai hien tai tu server duoi khoa `key` (#29): doi paper / "Thu lai" thi ket qua cu bi bo.
  const loadConversation = useCallback(
    (key: string) => {
      api
        .conversation(paperId)
        .then((c) => {
          if (keyRef.current !== key) return;
          setLoadError(null);
          setChat({ key, threadId: c.thread_id, messages: toChatMessages(c.messages) });
        })
        .catch((e: ApiCallError) => {
          if (keyRef.current !== key) return;
          // Khong tai duoc: KHONG cho hoi tiep (cau hoi dau se tao thread moi va giau het lich su cu).
          setChat({ key, threadId: null, messages: [] });
          setLoadError(e.message);
        });
    },
    [paperId],
  );

  useEffect(() => {
    const key = uid();
    keyRef.current = key;
    /* eslint-disable react-hooks/set-state-in-effect */
    setChat(null); // dang tai tu server
    setDraft("");
    setPending(null);
    setPdfOpen(false);
    setPdfTarget(null);
    setSheetRef(null);
    setLoadError(null);
    setLegacyNotice(hadLegacyHistory(typeof window === "undefined" ? null : window.localStorage));
    /* eslint-enable react-hooks/set-state-in-effect */
    loadConversation(key);
    return () => {
      // doi paper / unmount: huy request dang bay
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [paperId, loadConversation]);

  const retryLoad = useCallback(() => {
    const key = keyRef.current;
    if (!key) return;
    setLoadError(null);
    setChat(null); // hien "Dang tai..." trong luc tai lai
    loadConversation(key);
  }, [loadConversation]);

  const update = useCallback(
    (fn: (s: ChatState) => ChatState) =>
      setChat((prev) => (prev ? fn(prev) : prev)),
    [],
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [chat?.messages.length, pending]);

  const send = useCallback(
    async (question: string) => {
      if (!chat || pending || loadError || checkQuestion(question)) return;
      const key = chat.key;
      const applies = () => keyRef.current === key;
      const user: ChatMessage = { id: uid(), role: "user", content: question.trim(), createdAt: now() };
      update((s) => ({ ...s, messages: [...s.messages, user] }));
      setDraft("");
      const startedAt = now();
      setPending({ startedAt });
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const res = await api.ask({ question: user.content, paper_id: paperId, thread_id: chat.threadId }, controller.signal);
        if (!applies()) return;
        update((s) => ({
          ...s,
          threadId: res.thread_id,
          messages: [...s.messages, {
            id: uid(), role: "assistant", content: res.answer, createdAt: now(), sources: res.sources,
            grade: res.grade, rewriteCount: res.rewrite_count, elapsedMs: now() - startedAt,
          }],
        }));
      } catch (e) {
        if (!applies()) return;
        if (e instanceof DOMException && e.name === "AbortError") {
          update((s) => ({ ...s, messages: [...s.messages, { id: uid(), role: "assistant", content: "", createdAt: now(), stopped: true }] }));
        } else {
          const err = e as ApiCallError;
          update((s) => ({
            ...s,
            messages: [...s.messages, { id: uid(), role: "assistant", content: "", createdAt: now(), error: err.message, question: user.content }],
          }));
          setDraft(user.content); // giu lai cau hoi trong o nhap
        }
      } finally {
        // Request cu (da bi huy) khong duoc xoa trang thai cua request moi.
        if (abortRef.current === controller) {
          abortRef.current = null;
          setPending(null);
        }
        // Cap nhat so cau con lai (server da tru luot ke ca khi loi/huy).
        void refreshMe();
      }
    },
    [chat, pending, loadError, paperId, update, refreshMe],
  );

  const retry = useCallback(
    (msg: ChatMessage) => {
      if (!msg.question) return;
      update((s) => ({ ...s, messages: s.messages.filter((m) => m.id !== msg.id) }));
      void send(msg.question);
    },
    [update, send],
  );

  const openCitation = useCallback(
    (ref: CitationRef) => {
      // Mobile: hien sheet trich dan truoc, PDF chi mo tu nut trong sheet.
      if (mobile) {
        setSheetRef(ref);
        return;
      }
      // Desktop: ke ca bai khong co PDF van mo panel de panel bao "khong co ban PDF goc".
      setPdfTarget(pdfTargetFor(ref.source));
      setPdfOpen(true);
    },
    [mobile],
  );

  const closePdf = useCallback(() => setPdfOpen(false), []);

  function newConversation() {
    abortRef.current?.abort();
    abortRef.current = null;
    setPending(null);
    const key = uid();
    keyRef.current = key;
    setChat({ key, threadId: null, messages: [] });
    setDraft("");
    setLoadError(null);
    // Loi tao thread khong chan: lan hoi dau se tu tao.
    api
      .newConversation(paperId)
      .then((r) => {
        // Chi gan khi chua co thread: /ask nhanh hon da tao thread thi tra loi POST tre khong duoc de len.
        if (keyRef.current === key) setChat((s) => (s && s.key === key && s.threadId === null ? { ...s, threadId: r.thread_id } : s));
      })
      .catch(() => {});
  }

  const lastUserContent = [...(chat?.messages ?? [])].reverse().find((m) => m.role === "user")?.content;
  const askAgain = useCallback(() => {
    if (lastUserContent) void send(lastUserContent);
  }, [lastUserContent, send]);

  // Chi bao "khong tim thay" khi danh sach da tai thanh cong ma khong co bai nay; loi tai thi bao loi.
  if (!paper && error) {
    return (
      <main className="grid h-full place-items-center px-6 text-center">
        <div>
          <p className="font-serif text-[22px] font-semibold">Chưa mở được bài báo</p>
          <LibraryError className="mt-2" />
        </div>
      </main>
    );
  }
  if (!paper && loaded) {
    return (
      <main className="grid h-full place-items-center px-6 text-center">
        <div>
          <p className="font-serif text-[22px] font-semibold">Không tìm thấy bài báo</p>
          <p className="mt-1 text-muted-foreground">Bài có thể đã bị xoá. Chọn một bài khác ở thanh bên.</p>
        </div>
      </main>
    );
  }

  const messages = chat?.messages ?? [];
  // Goi y bam vao la gui cau hoi: tat khi dang loi tai hoi thoai hoac het luot hom nay.
  const suggestionsOff = loadError !== null || me?.quota.asks_left === 0;

  return (
    <div className="flex h-full min-w-0">
      <main className="flex min-w-0 flex-1 flex-col md:min-w-[420px]">
        {/* Thanh ben thu gon: nut "Mo thanh ben" noi o goc trai (app-shell), chua cho de khong de len tieu de. */}
        <header
          className={`flex h-[52px] shrink-0 items-center gap-2 border-b border-border px-3 md:px-6 ${sidebarCollapsed ? "md:pl-14" : ""}`}
        >
          <button onClick={openSidebar} aria-label="Mở thư viện" className="grid size-11 place-items-center rounded-[8px] md:hidden">
            <Menu className="size-5" />
          </button>
          {/* Duong ve trang ke luon thay duoc (truoc day chi co ten app o dau thanh ben, tren dien thoai bi an trong menu). */}
          <Link
            href="/thu-vien"
            aria-label="Về thư viện"
            className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-[6px] px-2 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground md:h-8 md:min-w-0"
          >
            <ArrowLeft className="size-4" /> <span className="hidden sm:inline">Thư viện</span>
          </Link>
          <h1 className="min-w-0 flex-1 truncate text-[14px] font-medium">
            {paper?.title ?? " "}
            <span className="ml-2 hidden font-mono text-[12px] font-normal text-faint sm:inline">{paperId}</span>
          </h1>
          {paper?.has_pdf && (
            <button
              aria-label={pdfOpen ? "Đóng PDF" : "Mở PDF"}
              onClick={() => {
                setPdfTarget((t) => t ?? { page: 1, quote: "", section: "", token: now() });
                setPdfOpen((o) => !o);
              }}
              className="flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-[6px] border border-border bg-card px-2.5 text-[13px] text-muted-foreground hover:border-border-strong md:h-8 md:min-w-0"
            >
              <FileText className="size-3.5" /> <span className="hidden sm:inline">{pdfOpen ? "Đóng PDF" : "Mở PDF"}</span>
            </button>
          )}
          <button
            onClick={newConversation}
            aria-label="Cuộc trò chuyện mới"
            className="flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-[6px] border border-border bg-card px-2.5 text-[13px] text-muted-foreground hover:border-border-strong md:h-8 md:min-w-0"
          >
            <SquarePen className="size-3.5" /> <span className="hidden sm:inline">Cuộc trò chuyện mới</span>
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-7 md:px-8">
          <div className="mx-auto max-w-[680px] space-y-6 pb-6">
            {legacyNotice && (
              <p className="rounded-[8px] bg-muted px-3 py-2 text-[13px] text-muted-foreground">
                Lịch sử trò chuyện cũ trên máy này không còn được giữ. Từ giờ cuộc trò chuyện được lưu theo tài khoản, máy nào cũng xem được.
              </p>
            )}
            {loadError && (
              <div role="alert" className="flex flex-wrap items-center gap-3 text-[13px] text-destructive">
                <p>Chưa tải được cuộc trò chuyện: {loadError}</p>
                <button
                  onClick={retryLoad}
                  className="min-h-11 rounded-[6px] border border-border bg-card px-3 text-foreground hover:border-border-strong md:min-h-8"
                >
                  Thử lại
                </button>
              </div>
            )}
            {!chat && <p className="pt-6 text-[14px] text-muted-foreground">Đang tải…</p>}
            {chat && messages.length === 0 && (
              <div className="pt-6">
                <p className="font-serif text-[22px] font-semibold leading-snug">{paper?.title}</p>
                <p className="mt-2 text-[14px] text-muted-foreground">Gợi ý để bắt đầu:</p>
                <ul className="mt-2 space-y-1.5">
                  {SUGGESTIONS.map((q) => (
                    <li key={q}>
                      <button disabled={suggestionsOff} onClick={() => void send(q)} className="min-h-11 py-1 text-left text-[15px] text-foreground underline decoration-border-strong underline-offset-4 hover:decoration-foreground disabled:cursor-not-allowed disabled:opacity-50 md:min-h-6">
                        {q}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {messages.map((m) =>
              m.role === "user" ? (
                <UserMessage key={m.id} msg={m} />
              ) : (
                <AssistantMessage
                  key={m.id}
                  msg={m}
                  onOpenCitation={openCitation}
                  onRetry={retry}
                  onAskAgain={askAgain}
                />
              ),
            )}
            {pending && <Thinking startedAt={pending.startedAt} />}
            <div ref={bottomRef} />
          </div>
        </div>

        <div className="shrink-0 px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-2 md:px-8 md:pb-5">
          <Composer
            value={draft}
            onChange={setDraft}
            onSend={() => void send(draft)}
            onStop={() => abortRef.current?.abort()}
            pending={pending !== null}
            disabled={!chat || !paper || loadError !== null}
            remaining={me ? { left: me.quota.asks_left, limit: me.quota.asks_limit } : undefined}
          />
        </div>
      </main>
      {pdfOpen && pdfTarget && (
        <PdfPanel paperId={paperId} target={pdfTarget} onClose={closePdf} fullscreen={mobile || narrow} />
      )}
      <PdfSheet
        refItem={sheetRef}
        onClose={() => setSheetRef(null)}
        onOpenPdf={() => {
          if (!sheetRef) return;
          setPdfTarget(pdfTargetFor(sheetRef.source));
          setSheetRef(null);
          setPdfOpen(true);
        }}
      />
    </div>
  );
}
