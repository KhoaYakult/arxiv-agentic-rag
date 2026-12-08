"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import type { PaperSummary } from "@/lib/types";

// Cache cap module: mot bai chi tai tom tat 1 lan trong phien. Tra loi ve sau khi dong tru/unmount
// van vao cache (khong bao loi); loi thi khong cache de "Thu lai" hoi lai.
const cache = new Map<string, PaperSummary>();
const inflight = new Map<string, Promise<PaperSummary>>();

// Chi danh cho test: xoa cache giua cac test.
export function __resetSummaryCache(): void {
  cache.clear();
  inflight.clear();
}

function load(paperId: string): Promise<PaperSummary> {
  const hit = cache.get(paperId);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(paperId);
  if (pending) return pending;
  const p = api
    .summary(paperId)
    .then((data) => {
      cache.set(paperId, data);
      return data;
    })
    .finally(() => inflight.delete(paperId));
  inflight.set(paperId, p);
  return p;
}

export interface SummaryState {
  state: "idle" | "loading" | "ok" | "error";
  data?: PaperSummary;
  retry: () => void;
}

// Ket qua loi gan voi id + lan thu: doi id/ban thu lai thi tu coi la dang tai (khong setState dong bo trong effect).
type Failure = { id: string; attempt: number };

export function useSummary(paperId: string, enabled: boolean): SummaryState {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [, bump] = useState(0);
  // Dong mo lai sau mot lan loi: bo trang thai loi cu ngay luc render (khong nhay "Thu lai" roi moi ve "dang tai"); effect ben duoi tu hoi lai.
  const [prevEnabled, setPrevEnabled] = useState(enabled);
  if (enabled !== prevEnabled) {
    setPrevEnabled(enabled);
    if (enabled) setFailure(null);
  }

  useEffect(() => {
    if (!enabled || cache.has(paperId)) return;
    // live: tra loi tre cho component da unmount thi chi vao cache (xem load), khong setState.
    let live = true;
    load(paperId).then(
      () => { if (live) bump((n) => n + 1); },
      () => { if (live) setFailure({ id: paperId, attempt }); },
    );
    return () => { live = false; };
  }, [paperId, enabled, attempt]);

  const retry = useCallback(() => {
    setFailure(null);
    setAttempt((n) => n + 1);
  }, []);

  const data = cache.get(paperId);
  if (data) return { state: "ok", data, retry };
  if (!enabled) return { state: "idle", retry };
  if (failure && failure.id === paperId && failure.attempt === attempt) return { state: "error", retry };
  return { state: "loading", retry };
}
