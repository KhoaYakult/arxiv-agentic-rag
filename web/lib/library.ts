// web/lib/library.ts - helper thuan cho bia bai bao tren ke (trang gioi thieu + /thu-vien).
export const COVER_COLORS = ["#1f4a3a", "#6e2a26", "#8a6420", "#22324f", "#4b2f45", "#1e4f55", "#7a3f22", "#4f5a2a"] as const;

// Hash FNV-1a 32 bit: cung paper_id luon cung mau, khong can luu vao DB.
export function coverColor(paperId: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < paperId.length; i++) {
    h ^= paperId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return COVER_COLORS[h % COVER_COLORS.length];
}

// "YYMM.NNNNN" -> 20YY; kieu cu "archive/YYMMNNN" -> 19YY (>= 91) hoac 20YY.
export function arxivYear(arxivId: string | null | undefined): number | null {
  if (!arxivId) return null;
  const modern = /^(\d{2})(\d{2})\.\d{4,5}(v\d+)?$/.exec(arxivId);
  if (modern) return 2000 + Number(modern[1]);
  const old = /^[a-z-]+(\.[A-Z]{2})?\/(\d{2})\d{5}(v\d+)?$/.exec(arxivId);
  if (old) {
    const yy = Number(old[2]);
    return yy >= 91 ? 1900 + yy : 2000 + yy;
  }
  return null;
}

export function formatAuthors(authors: string | null | undefined, max = 3): string | null {
  const names = (authors ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (names.length === 0) return null;
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} và ${names.length - max} tác giả khác`;
}

export function coverLabel(p: { arxiv_id?: string | null }): string {
  return p.arxiv_id || "PDF";
}

export function splitShelf<T>(items: T[]): [T[], T[]] {
  const half = Math.ceil(items.length / 2);
  return [items.slice(0, half), items.slice(half)];
}
