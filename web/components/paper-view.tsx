"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccountMenu } from "@/components/account-menu";
import { AssistantMessage, UserMessage } from "@/components/message";
import { Composer } from "@/components/composer";
import { LayoutSwitch } from "@/components/layout-switch";
import { LibraryError } from "@/components/library-error";
import { NewChatButton } from "@/components/new-chat-button";
import { PdfPanel } from "@/components/pdf-area";
import { PdfSheet } from "@/components/pdf-sheet";
import { ReadingLayout } from "@/components/reading-layout";
import { useMe } from "@/components/me-context";
import { usePapers } from "@/components/papers-context";
import { Thinking } from "@/components/thinking";
import { ApiCallError, api } from "@/lib/client-api";
import { hadLegacyHistory, toChatMessages, type ChatMessage } from "@/lib/chat-types";
import type { CitationRef } from "@/lib/citations";
import {
  DEFAULT_CHAT_WIDTH, effectiveMode, loadLayout, saveLayout, type LayoutMode,
} from "@/lib/reading-layout";
import { useIsMobile, useIsNarrow } from "@/lib/use-is-mobile";
import { checkQuestion } from "@/lib/validate";

export interface PdfTarget {
  page: number;
  quote: string;
  section: string;
  token: number;
}

// Mo PDF tu cong tac bo cuc (khong qua trich dan): trang 1, khong to sang. token co dinh = khong keo lai trang.
const DEFAULT_TARGET: PdfTarget = { page: 1, quote: "", section: "", token: 0 };

// localStorage co the nem loi (che do rieng tu / bi chan): coi nhu khong co.
function safeStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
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
  const paper = papers.find((p) => p.paper_id === paperId);
  const [chat, setChat] = useState<ChatState | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<{ startedAt: number } | null>(null);
  const [pdfTarget, setPdfTarget] = useState<PdfTarget | null>(null);
  // Bo cuc man doc (SSR: both/600; doc tu localStorage mot lan sau khi mount, chi luu sau khi da doc).
  const [layout, setLayout] = useState<{ mode: LayoutMode; chatWidth: number }>({ mode: "both", chatWidth: DEFAULT_CHAT_WIDTH });
  const [hydrated, setHydrated] = useState(false);
  // PDF che toan man hinh (man hep, hoac bai chua co co has_pdf): khong luu vao bo cuc (khong de dien thoai mo len la thay PDF).
  const [overlayPdfOpen, setOverlayPdfOpen] = useState(false);
  // Chuyen dong cua ReadingLayout chi bat sau khi bo cuc da luu duoc ap dung (tranh truot luc tai trang).
  const [animate, setAnimate] = useState(false);
  const [pdfMounted, setPdfMounted] = useState(false); // chi tai PDF khi tung duoc hien
  const [sheetRef, setSheetRef] = useState<CitationRef | null>(null);
  const mobile = useIsMobile();
  const narrow = useIsNarrow();
  // Boolean(...) thay cho `?? false`: React Compiler lint bao sai loi memoization voi toan tu ??.
  const hasPdf = Boolean(paper?.has_pdf);
  // Danh sach bai chua tai xong (paper chua co): dung bo cuc luu nhu the bai CO PDF (cot PDF chi la khoang trong,
  // giu cho cong tac bo cuc) de luc papers ve khong phai doi bo cuc (CLS). Ve toi nhung bai khong co PDF thi roi ve chat, khong chuyen dong.
  const papersPending = !paper;
  const shown = effectiveMode(layout.mode, hasPdf || papersPending, narrow);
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
    setOverlayPdfOpen(false);
    setPdfMounted(false);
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

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLayout(loadLayout(safeStorage()));
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (hydrated) saveLayout(safeStorage(), layout);
  }, [hydrated, layout]);
  useEffect(() => {
    // chi bat chuyen dong khi da doc bo cuc luu VA da biet bai co PDF hay khong (papers da tai)
    if (!hydrated || papersPending) return;
    // hai khung hinh: de lan ve voi bo cuc da luu xong (transition: none) roi moi bat chuyen dong
    let id2 = 0;
    const id1 = requestAnimationFrame(() => {
      id2 = requestAnimationFrame(() => setAnimate(true));
    });
    return () => {
      cancelAnimationFrame(id1);
      cancelAnimationFrame(id2);
    };
  }, [hydrated, papersPending]);

  // Chi mount PDF luc no duoc hien lan dau; sau do giu mount (an bang opacity/inert) de khong tai lai khi doi bo cuc.
  // Khong cho danh sach bai: xin link PDF song song voi /papers (bai khong co PDF thi danh sach ve se go cot nay).
  // Phai doc xong bo cuc luu (hydrated), neu khong nguoi chi xem Chat cung bi tai PDF.
  const mayHavePdf = hasPdf || papersPending;
  const showPdfColumn = hydrated && mayHavePdf && !narrow && shown !== "chat";
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (showPdfColumn) setPdfMounted(true);
  }, [showPdfColumn]);

  const setMode = useCallback((mode: LayoutMode) => setLayout((l) => (l.mode === mode ? l : { ...l, mode })), []);
  const setChatWidth = useCallback((chatWidth: number) => setLayout((l) => (l.chatWidth === chatWidth ? l : { ...l, chatWidth })), []);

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
            messages: [...s.messages, { id: uid(), role: "assistant", content: "", createdAt: now(), error: err.message, errorCode: err.code, question: user.content }],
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
      setPdfTarget(pdfTargetFor(ref.source));
      // has_pdf co the cu (PDF len Storage sau khi bai 'ready'): luon mo gi do nhin thay duoc. Man hep hoac bai chua
      // co co has_pdf -> panel che man hinh (tu lay pdf-url, khong co thi bao "khong co ban PDF goc").
      if (narrow || !hasPdf) setOverlayPdfOpen(true);
      else if (shown === "chat") setMode("both"); // dang an PDF thi mo ra canh khung chat
    },
    [mobile, narrow, hasPdf, shown, setMode],
  );

  const closeNarrowPdf = useCallback(() => setOverlayPdfOpen(false), []);
  const onLayoutChange = useCallback(
    (m: LayoutMode) => (narrow ? setOverlayPdfOpen(m === "pdf") : setMode(m)),
    [narrow, setMode],
  );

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
          <p className="mt-1 text-muted-foreground">
            Bài có thể đã bị xoá.{" "}
            <Link href="/thu-vien" className="text-brass underline underline-offset-4 hover:text-brass-hover">Về thư viện để chọn bài khác</Link>.
          </p>
        </div>
      </main>
    );
  }

  const messages = chat?.messages ?? [];
  // Goi y bam vao la gui cau hoi: tat khi dang loi tai hoi thoai hoac het luot hom nay.
  const suggestionsOff = loadError !== null || me?.quota.asks_left === 0;
  const switchValue: LayoutMode = narrow ? (overlayPdfOpen ? "pdf" : "chat") : shown;

  // Noi dung khung chat: dung chung cho ca ReadingLayout (>= 1024 px) lan man hep.
  const chatBody = (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-7 md:px-8">
        <div className="space-y-6 pb-6">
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
              <p className="font-literata text-[22px] font-semibold leading-snug">{paper?.title}</p>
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
    </>
  );

  return (
    <div className="flex h-full min-w-0 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 md:gap-3.5 md:px-5">
        {/* Duong ve trang ke luon thay duoc, ke ca tren dien thoai (chi con mui ten). */}
        <Link
          href="/thu-vien"
          aria-label="Về thư viện"
          className="press inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-[8px] px-2.5 text-[14px] text-cream-2 hover:bg-cream/[0.07] hover:text-cream md:min-h-9 md:min-w-0"
        >
          <ArrowLeft className="size-4" aria-hidden /> <span className="hidden sm:inline">Thư viện</span>
        </Link>
        <span aria-hidden className="hidden h-5 w-px shrink-0 bg-cream/[0.14] sm:block" />
        <div className="flex min-w-0 flex-1 items-baseline gap-3.5">
          <h1 className="min-w-0 truncate font-literata text-[15px] font-medium sm:text-[17px]">{paper?.title ?? " "}</h1>
          <span className="hidden shrink-0 font-mono text-[12px] text-faint md:inline">{paper?.arxiv_id ?? paperId}</span>
        </div>
        <LayoutSwitch value={switchValue} onChange={onLayoutChange} hasPdf={hasPdf} narrow={narrow} reserve={papersPending} />
        {paper?.arxiv_id && (
          <a
            href={`https://arxiv.org/abs/${paper.arxiv_id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="press hidden h-9 shrink-0 items-center gap-1.5 rounded-[8px] px-2.5 text-[13px] text-cream-2 hover:bg-cream/[0.07] hover:text-cream md:inline-flex"
          >
            arXiv ↗
          </a>
        )}
        <NewChatButton onClick={newConversation} />
        <AccountMenu />
      </header>

      <div className="min-h-0 flex-1">
        {narrow ? (
          <main className="flex h-full min-w-0 flex-col">{chatBody}</main>
        ) : (
          <ReadingLayout
            mode={shown}
            chatWidth={layout.chatWidth}
            onChatWidth={setChatWidth}
            animate={animate}
            chat={<main className="flex h-full min-h-0 w-full flex-col">{chatBody}</main>}
            pdf={
              pdfMounted && mayHavePdf ? (
                <PdfPanel key={paperId} paperId={paperId} target={pdfTarget ?? DEFAULT_TARGET} embedded />
              ) : null
            }
          />
        )}
      </div>

      {overlayPdfOpen && (narrow || !hasPdf) && (
        <PdfPanel key={paperId} paperId={paperId} target={pdfTarget ?? DEFAULT_TARGET} onClose={closeNarrowPdf} fullscreen />
      )}
      <PdfSheet
        refItem={sheetRef}
        onClose={() => setSheetRef(null)}
        onOpenPdf={() => {
          if (!sheetRef) return;
          setPdfTarget(pdfTargetFor(sheetRef.source));
          setSheetRef(null);
          setOverlayPdfOpen(true);
        }}
      />
    </div>
  );
}
