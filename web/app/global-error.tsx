"use client";
import { useEffect } from "react";
import { reportClientError } from "@/lib/report-client";

// Thay ca layout goc khi loi, nen tu mang mau (khong co globals.css).
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    void reportClientError(error);
  }, [error]);
  return (
    <html lang="vi">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#15291f", color: "#efe6d2", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 22 }}>Trang gặp lỗi</h1>
          <p>Lỗi đã được ghi lại. Bạn thử tải lại trang nhé.</p>
          <button type="button" onClick={() => location.reload()} style={{ minHeight: 44, padding: "0 20px", borderRadius: 8, border: 0, background: "#d9b86c", color: "#15291f", fontSize: 16 }}>
            Tải lại
          </button>
        </main>
      </body>
    </html>
  );
}
