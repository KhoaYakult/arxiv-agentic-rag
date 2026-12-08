"use client";

import { IngestToasts } from "@/components/ingest-toasts";
import { MeProvider } from "@/components/me-context";
import { OfflineBanner } from "@/components/offline-banner";
import { PapersProvider } from "@/components/papers-context";

// Khung chung cho moi trang trong (app): mot chuoi provider, banner mat mang va thong bao ingest toan app.
export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <MeProvider>
      <PapersProvider>
        <div className="flex h-dvh flex-col overflow-hidden">
          <OfflineBanner />
          <IngestToasts />
          <div className="min-h-0 flex-1">{children}</div>
        </div>
      </PapersProvider>
    </MeProvider>
  );
}
