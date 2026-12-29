"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ApiCallError, api } from "@/lib/client-api";
import type { Paper, UploadResult } from "@/lib/types";

export interface IngestJob {
  key: string;
  paperId: string | null;
  title: string;
  status: "sending" | "processing" | "ready" | "failed";
  error?: string;
  startedAt: number;
  // Tien do luc processing. chunksTotal = 0 / undefined: con dang doc PDF, chua biet co bao nhieu doan.
  chunksDone?: number;
  chunksTotal?: number;
  // true = job xong khi nguoi dung khong con cho (khong tu chuyen trang) -> hien thong bao nho.
  notify?: boolean;
}

interface PapersValue {
  papers: Paper[];
  loading: boolean;
  // true sau lan tai /papers dau tien thanh cong: phan biet "thu vien trong" voi "chua tai duoc".
  loaded: boolean;
  error: string | null;
  offline: boolean;
  refresh: () => Promise<void>;
  ingests: IngestJob[];
  startUpload: (file: File) => Promise<void>;
  startArxiv: (arxivId: string) => Promise<void>;
  dismissIngest: (key: string) => void;
  // O "Them bai bao" goi luc hien ra; ham tra ve goi luc dong. Con o nao mo = nguoi dung con cho bai.
  watchIngests: () => () => void;
  removePaper: (paperId: string) => Promise<void>;
}

const PapersContext = createContext<PapersValue | null>(null);
const POLL_MS = 2000;
// API danh dau 'failed' sau 20 phut (STUCK_JOB_AFTER); cho them 1 phut de lay ket luan cua API.
const POLL_LIMIT_MS = 21 * 60 * 1000;
const FAILED_MESSAGE =
  "Xử lý thất bại, lượt thêm bài của bạn được hoàn lại. Nguyên nhân thường gặp: PDF không đọc được (ví dụ bản quét), hoặc dịch vụ AI đang quá tải hay đã hết lượt miễn phí. Hãy thử lại sau ít phút; nếu vẫn lỗi, lượt miễn phí sẽ được cấp lại vào khoảng 14–15 giờ chiều.";
const TIMEOUT_MESSAGE = "Đã chờ hơn 20 phút mà bài chưa xong. Hãy tải lại trang sau ít phút để xem bài đã có trong thư viện chưa.";

export function usePapers(): PapersValue {
  const v = useContext(PapersContext);
  if (!v) throw new Error("usePapers phải nằm trong <PapersProvider>");
  return v;
}

export function PapersProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  // Poll chay trong interval dai han -> doc pathname hien tai qua ref, khong de no vao deps.
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);
  const [papers, setPapers] = useState<Paper[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  // Dem so lan that bai lien tiep: doi gia tri de effect backoff tu hen lai lan nua khi offline van true.
  const [failures, setFailures] = useState(0);
  const [ingests, setIngests] = useState<IngestJob[]>([]);
  const retryDelay = useRef(2000);

  const refresh = useCallback(async () => {
    try {
      const { papers } = await api.papers();
      setPapers(papers);
      setLoaded(true);
      setError(null);
      setOffline(false);
      setFailures(0);
      retryDelay.current = 2000;
    } catch (e) {
      const err = e as ApiCallError;
      if (err.code === "backend_down" || err.code === "timeout") {
        setOffline(true);
        setFailures((n) => n + 1);
        setError(null); // banner offline da bao roi
      } else setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Tai danh sach luc mount: setState chi chay sau await nen khong gay render day chuyen.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  // Mat ket noi: thu lai voi backoff 2s -> 4s -> ... -> 30s.
  useEffect(() => {
    if (!offline) return;
    const t = setTimeout(() => {
      retryDelay.current = Math.min(retryDelay.current * 2, 30_000);
      void refresh();
    }, retryDelay.current);
    return () => clearTimeout(t);
  }, [offline, failures, refresh]);

  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = () => void refresh();
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, [refresh]);

  const patch = useCallback(
    (key: string, p: Partial<IngestJob>) => setIngests((list) => list.map((j) => (j.key === key ? { ...j, ...p } : j))),
    [],
  );

  const onLibrary = useCallback(() => pathnameRef.current === "/thu-vien", []);
  // Chi tu mo bai moi khi o "Them bai bao" con mo; dong roi hoac sang trang khac thi bao bang notify.
  const watchers = useRef(0);
  const watchIngests = useCallback(() => {
    watchers.current += 1;
    return () => {
      watchers.current -= 1;
    };
  }, []);

  const onReady = useCallback(
    async (key: string, paperId: string, title: string) => {
      // Xet TRUOC refresh(): bai dau tien vao danh sach thi o them bai cua thu vien trong bien mat.
      const waiting = onLibrary() && watchers.current > 0;
      patch(key, { paperId, title, status: "ready" });
      await refresh();
      if (waiting && onLibrary()) router.push(`/p/${encodeURIComponent(paperId)}`);
      else patch(key, { notify: true });
    },
    [patch, refresh, router, onLibrary],
  );

  const onAccepted = useCallback(
    async (key: string, res: UploadResult) => {
      if (res.status === "ready") {
        await onReady(key, res.paper_id, res.title);
        return;
      }
      patch(key, { paperId: res.paper_id, title: res.title, status: "processing" });
    },
    [patch, onReady],
  );

  const start = useCallback(
    async (title: string, send: () => Promise<UploadResult>) => {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setIngests((list) => [{ key, paperId: null, title, status: "sending", startedAt: Date.now() }, ...list]);
      try {
        await onAccepted(key, await send());
      } catch (e) {
        patch(key, { status: "failed", error: (e as ApiCallError).message });
      }
    },
    [onAccepted, patch],
  );

  const startUpload = useCallback((file: File) => start(file.name, () => api.upload(file)), [start]);
  const startArxiv = useCallback((id: string) => start(`arXiv ${id}`, () => api.importArxiv(id)), [start]);
  const dismissIngest = useCallback((key: string) => setIngests((list) => list.filter((j) => j.key !== key)), []);

  // Poll status cua cac job dang 'processing'. finished: tranh xu ly 2 lan khi 2 vong poll chong nhau.
  const finished = useRef<Set<string>>(new Set());
  useEffect(() => {
    const active = ingests.filter((j) => j.status === "processing" && j.paperId);
    if (!active.length) return;
    const t = setInterval(async () => {
      for (const job of active) {
        if (finished.current.has(job.key)) continue;
        if (Date.now() - job.startedAt > POLL_LIMIT_MS) {
          finished.current.add(job.key);
          patch(job.key, { status: "failed", error: TIMEOUT_MESSAGE, notify: !onLibrary() });
          continue;
        }
        try {
          const s = await api.status(job.paperId!);
          if (finished.current.has(job.key)) continue;
          if (s.status === "ready") {
            finished.current.add(job.key);
            await onReady(job.key, s.paper_id, s.title);
          } else if (s.status === "failed") {
            finished.current.add(job.key);
            patch(job.key, { status: "failed", error: FAILED_MESSAGE, notify: !onLibrary() });
          } else if (s.num_chunks !== job.chunksTotal || (s.chunks_done ?? 0) !== job.chunksDone) {
            patch(job.key, { chunksTotal: s.num_chunks, chunksDone: s.chunks_done ?? 0 });
          }
        } catch {
          // loi mang tam thoi: lan poll sau thu lai
        }
      }
    }, POLL_MS);
    return () => clearInterval(t);
  }, [ingests, patch, onReady, onLibrary]);

  const removePaper = useCallback(
    async (paperId: string) => {
      await api.remove(paperId);
      try {
        window.localStorage.removeItem(`pr:chat:${paperId}`);
      } catch {
        // localStorage bi chan: bo qua
      }
      await refresh();
    },
    [refresh],
  );

  return (
    <PapersContext.Provider
      value={{ papers, loading, loaded, error, offline, refresh, ingests, startUpload, startArxiv, dismissIngest, watchIngests, removePaper }}
    >
      {children}
    </PapersContext.Provider>
  );
}
