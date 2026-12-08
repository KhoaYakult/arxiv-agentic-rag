import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Header an toan cho moi trang: chan nhung khung (clickjacking), chan doan MIME, gioi han referrer va quyen thiet bi.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  // Ban cu co trang /login (mat khau chung); gio dang nhap nam o trang chu. Query (?next=...) duoc Next giu nguyen.
  async redirects() {
    return [{ source: "/login", destination: "/", permanent: false }];
  },
  turbopack: {
    // Safari/iOS < 18 khong co URL.parse / Promise.withResolvers (build hien dai cua pdf.js can chung)
    // -> react-pdf phai nap build "legacy". Alias khop nguyen ten module "pdfjs-dist" (import thuan cua react-pdf).
    resolveAlias: {
      "pdfjs-dist": "pdfjs-dist/legacy/build/pdf.mjs",
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
