// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { LEGACY_PREFIX, hadLegacyHistory, toChatMessages } from "@/lib/chat-types";

describe("toChatMessages", () => {
  it("doi tin nhan server sang ChatMessage, giu sources va thu tu", () => {
    const out = toChatMessages([
      { id: 1, role: "user", content: "q", sources: [], created_at: "2026-12-05T03:00:00Z" },
      { id: 2, role: "assistant", content: "a [1]", created_at: "2026-12-05T03:00:01Z",
        sources: [{ chunk_id: "c1", section: "S", content_preview: "t", text: "t", page_num: 2 }] },
    ]);
    expect(out.map((m) => [m.id, m.role, m.content])).toEqual([["s1", "user", "q"], ["s2", "assistant", "a [1]"]]);
    expect(out[1].sources?.[0].page_num).toBe(2);
    expect(out[0].createdAt).toBe(Date.parse("2026-12-05T03:00:00Z"));
  });
});

describe("hadLegacyHistory", () => {
  it("phat hien va xoa lich su localStorage cu, chi bao 1 lan", () => {
    localStorage.setItem(`${LEGACY_PREFIX}p1`, "{}");
    localStorage.setItem("other", "x");
    expect(hadLegacyHistory(localStorage)).toBe(true);
    expect(localStorage.getItem(`${LEGACY_PREFIX}p1`)).toBeNull();
    expect(localStorage.getItem("other")).toBe("x");
    expect(hadLegacyHistory(localStorage)).toBe(false);
  });
  it("storage bi chan -> false, khong nem loi", () => {
    expect(hadLegacyHistory(null)).toBe(false);
  });
});
