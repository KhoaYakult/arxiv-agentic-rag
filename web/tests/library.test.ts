import { describe, expect, it } from "vitest";
import {
  COVER_COLORS, arxivYear, categoryKey, categoryLabel, categoryTabs, coverArt, coverColor, coverLabel, coverPattern,
  formatAuthors, paperCategoryKey, relativeTimeVi, splitShelf, tabMatches,
} from "@/lib/library";

describe("coverColor", () => {
  it("is stable and from the palette", () => {
    expect(coverColor("arxiv-1706.03762")).toBe(coverColor("arxiv-1706.03762"));
    expect(COVER_COLORS).toContain(coverColor("anything"));
  });
  it("spreads different ids", () => {
    const ids = Array.from({ length: 40 }, (_, i) => `paper-${i}`);
    expect(new Set(ids.map(coverColor)).size).toBeGreaterThan(4);
  });
});

describe("arxivYear", () => {
  it.each([
    ["1706.03762", 2017], ["2401.15884v2", 2024], ["hep-th/9901001", 1999], ["math/0211159", 2002],
    [null, null], ["", null], ["garbage", null],
  ])("%s -> %s", (id, year) => expect(arxivYear(id as string | null)).toBe(year));
});

describe("formatAuthors", () => {
  it("keeps up to 3", () => expect(formatAuthors("A, B, C")).toBe("A, B, C"));
  it("summarises the rest", () => expect(formatAuthors("A, B, C, D, E")).toBe("A, B, C và 2 tác giả khác"));
  it("null/blank", () => {
    expect(formatAuthors(null)).toBeNull();
    expect(formatAuthors("  ")).toBeNull();
  });
});

describe("coverLabel", () => {
  it("arXiv id or PDF", () => {
    expect(coverLabel({ arxiv_id: "1706.03762" })).toBe("1706.03762");
    expect(coverLabel({ arxiv_id: null })).toBe("PDF");
    expect(coverLabel({})).toBe("PDF");
  });
});

describe("splitShelf", () => {
  it("one item stays on the first tier", () => expect(splitShelf([1])).toEqual([[1], []]));
  it("splits evenly, first tier gets the extra", () => expect(splitShelf([1, 2, 3, 4, 5])).toEqual([[1, 2, 3], [4, 5]]));
  it("empty", () => expect(splitShelf([])).toEqual([[], []]));
});

describe("categories", () => {
  it("keys and labels", () => {
    expect(categoryKey("cs.CL")).toBe("cs.CL");
    expect(categoryKey("q-bio.NC")).toBe("other");
    expect(categoryKey(null)).toBe("upload");
    expect(categoryKey("")).toBe("upload");
    expect(categoryLabel("cs.CV")).toBe("Thị giác máy");
    expect(categoryLabel("other")).toBe("Khác");
    expect(categoryLabel("upload")).toBe("Tải lên");
    expect(categoryLabel("all")).toBe("Tất cả");
  });
  it("paperCategoryKey: arXiv paper without category is Khác, only uploads are Tải lên", () => {
    expect(paperCategoryKey({ arxiv_id: "1706.03762", arxiv_category: null })).toBe("other");
    expect(paperCategoryKey({ arxiv_id: null, arxiv_category: null })).toBe("upload");
    expect(paperCategoryKey({ arxiv_category: "cs.LG" })).toBe("cs.LG");
    expect(paperCategoryKey({ arxiv_id: "1706.03762", arxiv_category: "q-bio.NC" })).toBe("other");
  });
  it("tabs: all first, top 5 by count, rest into Khác", () => {
    const cats = ["cs.CL", "cs.CL", "cs.CL", "cs.CV", "cs.CV", "cs.LG", "cs.AI", "cs.IR", "cs.CR", null, "q-bio.NC"];
    const papers = cats.map((c) => ({ arxiv_id: c ? "1706.03762" : null, arxiv_category: c }));
    const tabs = categoryTabs(papers);
    expect(tabs[0]).toEqual({ key: "all", label: "Tất cả", count: 11 });
    expect(tabs.slice(1, 3).map((t) => t.key)).toEqual(["cs.CL", "cs.CV"]);
    expect(tabs.filter((t) => !["all", "other"].includes(t.key))).toHaveLength(5);
    const other = tabs.at(-1)!;
    expect(other.key).toBe("other");
    expect(tabs.reduce((n, t) => (t.key === "all" ? n : n + t.count), 0)).toBe(11);
    expect(tabMatches(papers[10], "other", tabs)).toBe(true);
    expect(tabMatches(papers[0], "cs.CL", tabs)).toBe(true);
    expect(tabMatches(papers[0], "other", tabs)).toBe(false);
    expect(tabMatches(papers[0], "all", tabs)).toBe(true);
    // moi bai khop dung 1 tab (khong tinh "all")
    for (const p of papers) expect(tabs.filter((t) => t.key !== "all" && tabMatches(p, t.key, tabs))).toHaveLength(1);
  });
  it("no Khác tab when nothing overflows", () => {
    expect(categoryTabs([{ arxiv_id: "1", arxiv_category: "cs.CL" }]).map((t) => t.key)).toEqual(["all", "cs.CL"]);
  });
  it("not-yet-backfilled arXiv papers fall into Khác", () => {
    const tabs = categoryTabs([{ arxiv_id: "1706.03762", arxiv_category: null }, { arxiv_id: null, arxiv_category: null }]);
    expect(tabs.map((t) => [t.key, t.count])).toEqual([["all", 2], ["upload", 1], ["other", 1]]);
  });
});

describe("cover art", () => {
  it("pattern is stable 0-7 and art includes the color", () => {
    const n = coverPattern("arxiv-1706.03762");
    expect(n).toBe(coverPattern("arxiv-1706.03762"));
    expect(n).toBeGreaterThanOrEqual(0);
    expect(n).toBeLessThan(8);
    expect(coverArt("arxiv-1706.03762")).toMatch(/#[0-9a-f]{6}$/);
  });
  it("every pattern index yields a valid layer string", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) seen.add(coverPattern(`paper-${i}`));
    expect(seen.size).toBe(8);
  });
});

describe("relativeTimeVi", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  it.each([
    ["2026-12-06T11:59:30Z", "vừa xong"],
    ["2026-12-06T11:30:00Z", "30 phút trước"],
    ["2026-12-06T07:00:00Z", "5 giờ trước"],
    ["2026-12-05T10:00:00Z", "hôm qua"],
    ["2026-12-01T12:00:00Z", "5 ngày trước"],
    ["2026-10-01T12:00:00Z", "01/10/2026"],
    [null, ""],
    ["garbage", ""],
  ])("%s → %s", (iso, out) => expect(relativeTimeVi(iso as string | null, now)).toBe(out));
});
