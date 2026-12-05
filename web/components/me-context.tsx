"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import type { Me } from "@/lib/types";

const Ctx = createContext<{ me: Me | null; refresh: () => Promise<void> }>({ me: null, refresh: async () => {} });

export function MeProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const refresh = useCallback(async () => {
    try {
      setMe(await api.me());
    } catch {
      // Loi tam thoi: giu gia tri cu; 401 da duoc client-api chuyen trang.
    }
  }, []);
  useEffect(() => {
    // setState chi chay sau await nen khong gay render day chuyen.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);
  return <Ctx.Provider value={{ me, refresh }}>{children}</Ctx.Provider>;
}

export const useMe = () => useContext(Ctx);
