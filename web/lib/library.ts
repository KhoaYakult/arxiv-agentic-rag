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

// ---- Danh muc (loc theo the loai arXiv) ----
export const CATEGORY_NAMES: Record<string, string> = {
  "cs.CL": "Ngôn ngữ",
  "cs.CV": "Thị giác máy",
  "cs.LG": "Học máy",
  "cs.AI": "Trí tuệ nhân tạo",
  "cs.IR": "Tìm kiếm thông tin",
  "cs.CR": "Bảo mật",
  "cs.RO": "Robot",
  "stat.ML": "Thống kê học máy",
};

const MAX_CATEGORY_TABS = 5;

// Ma the loai tho -> khoa: ma biet truoc | "other" (ma la) | "upload" (khong co ma).
export function categoryKey(cat: string | null | undefined): string {
  if (!cat) return "upload";
  return Object.prototype.hasOwnProperty.call(CATEGORY_NAMES, cat) ? cat : "other";
}

// Bai arXiv chua duoc backfill the loai (NULL) tinh la "Khác"; chi bai tai PDF len moi la "Tải lên".
export function paperCategoryKey(p: { arxiv_id?: string | null; arxiv_category?: string | null }): string {
  return p.arxiv_category ? categoryKey(p.arxiv_category) : p.arxiv_id ? "other" : "upload";
}

export function categoryLabel(key: string): string {
  if (key === "all") return "Tất cả";
  if (key === "other") return "Khác";
  if (key === "upload") return "Tải lên";
  return CATEGORY_NAMES[key] ?? "Khác";
}

export interface CategoryTab {
  key: string;
  label: string;
  count: number;
}

type CategorizedPaper = { arxiv_id?: string | null; arxiv_category?: string | null };

// "Tất cả" dau tien, toi da 5 the loai nhieu bai nhat (hoa: ten A-Z), phan con lai gop vao "Khác" (luon cuoi).
export function categoryTabs(papers: CategorizedPaper[]): CategoryTab[] {
  const counts = new Map<string, number>();
  let otherCount = 0;
  for (const p of papers) {
    const k = paperCategoryKey(p);
    if (k === "other") otherCount++;
    else counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const ranked = [...counts.entries()]
    .map(([key, count]) => ({ key, label: categoryLabel(key), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "vi"));
  const top = ranked.slice(0, MAX_CATEGORY_TABS);
  otherCount += ranked.slice(MAX_CATEGORY_TABS).reduce((n, t) => n + t.count, 0);
  const tabs: CategoryTab[] = [{ key: "all", label: categoryLabel("all"), count: papers.length }, ...top];
  if (otherCount > 0) tabs.push({ key: "other", label: categoryLabel("other"), count: otherCount });
  return tabs;
}

export function tabMatches(p: CategorizedPaper, tabKey: string, tabs: CategoryTab[]): boolean {
  if (tabKey === "all") return true;
  const k = paperCategoryKey(p);
  if (tabKey === "other") return k === "other" || !tabs.some((t) => t.key === k);
  return k === tabKey;
}

// ---- Hoa van bia (khac seed voi coverColor de mau va hoa van doc lap nhau) ----
export function coverPattern(paperId: string): number {
  let h = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < paperId.length; i++) {
    h ^= paperId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h >>> 8) % 8;
}

const L = "rgba(239, 230, 210, 0.07)";
const COVER_PATTERNS: readonly string[] = [
  `repeating-linear-gradient(45deg, ${L} 0 2px, transparent 2px 12px)`,
  `repeating-linear-gradient(-45deg, ${L} 0 2px, transparent 2px 12px)`,
  `repeating-linear-gradient(0deg, ${L} 0 1px, transparent 1px 9px)`,
  `repeating-linear-gradient(90deg, ${L} 0 1px, transparent 1px 9px)`,
  `radial-gradient(circle at 18% 14%, ${L} 0 22%, transparent 23%)`,
  `radial-gradient(circle, ${L} 0 1.5px, transparent 2px) 0 0 / 12px 12px`,
  `linear-gradient(135deg, ${L} 0 30%, transparent 30%)`,
  `linear-gradient(0deg, ${L} 0 18%, transparent 18%)`,
];

// Gia tri CSS `background`: lop hoa van + mau nen (mau nen luon o cuoi chuoi).
export function coverArt(paperId: string): string {
  return `${COVER_PATTERNS[coverPattern(paperId)]}, ${coverColor(paperId)}`;
}

// ---- Thoi gian tuong doi tieng Viet ----
export function relativeTimeVi(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const sec = Math.max(0, Math.floor((now - t) / 1000));
  if (sec < 60) return "vừa xong";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} phút trước`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} giờ trước`;
  const day = Math.floor(hour / 24);
  if (day === 1) return "hôm qua";
  if (day < 30) return `${day} ngày trước`;
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}
