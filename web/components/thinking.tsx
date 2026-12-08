"use client";

import { useEffect, useState } from "react";

// API chua streaming -> khong biet buoc that; hien 1 dong trung thuc + dong ho giay + thanh tien do
// chay mot lan toi ~92% (khong lap, khong nhap nhay: chi de bao hieu dang lam viec).
export function Thinking({ startedAt }: { startedAt: number }) {
  const [visible, setVisible] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const show = setTimeout(() => setVisible(true), 200); // khong nhay khi tra loi nhanh
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(show);
      clearInterval(tick);
    };
  }, []);
  if (!visible) return null;
  const secs = Math.max(0, Math.floor((now - startedAt) / 1000));
  return (
    <div role="status" aria-live="polite" className="mt-1">
      <div className="flex items-center gap-2.5 text-[14px] text-cream-2">
        <span>Đang tìm và đọc các đoạn liên quan trong bài…</span>
        <span className="font-mono text-[12px] text-faint tabular-nums">{secs} giây</span>
      </div>
      <span aria-hidden className="mt-2.5 block h-[3px] max-w-[360px] overflow-hidden rounded-[2px] bg-cream/[0.08]">
        <span className="fill-bar block h-full bg-brass" />
      </span>
    </div>
  );
}
