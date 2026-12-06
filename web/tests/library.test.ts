import { describe, expect, it } from "vitest";
import { COVER_COLORS, arxivYear, coverColor, coverLabel, formatAuthors, splitShelf } from "@/lib/library";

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
