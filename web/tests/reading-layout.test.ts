import { describe, expect, it } from "vitest";
import { DEFAULT_CHAT_WIDTH, clampChatWidth, effectiveMode, loadLayout, saveLayout, STORAGE_KEY } from "@/lib/reading-layout";

const mem = (v: string | null) => ({ getItem: () => v });

describe("clampChatWidth", () => {
  it("keeps both minimums", () => {
    expect(clampChatWidth(100, 1400)).toBe(360);
    expect(clampChatWidth(1300, 1400)).toBe(1020);
    expect(clampChatWidth(700, 1400)).toBe(700);
  });
  it("tiny container falls back to the chat minimum", () => expect(clampChatWidth(500, 600)).toBe(360));
  it("non-finite input falls back to the default width", () => {
    expect(clampChatWidth(Number.NaN, 1400)).toBe(DEFAULT_CHAT_WIDTH);
    expect(clampChatWidth(700, Number.NaN)).toBe(DEFAULT_CHAT_WIDTH);
    expect(clampChatWidth(Number.POSITIVE_INFINITY, 1400)).toBe(DEFAULT_CHAT_WIDTH);
    expect(clampChatWidth(700, Number.POSITIVE_INFINITY)).toBe(DEFAULT_CHAT_WIDTH);
  });
});

describe("loadLayout", () => {
  it("defaults on missing / garbage / bad values", () => {
    for (const v of [null, "not json", '{"mode":"x","chatWidth":-5}', '{"mode":"both","chatWidth":"wide"}', "[]"]) {
      expect(loadLayout(mem(v))).toEqual({ mode: "both", chatWidth: DEFAULT_CHAT_WIDTH });
    }
  });
  it("reads a valid value", () => expect(loadLayout(mem('{"mode":"pdf","chatWidth":720}'))).toEqual({ mode: "pdf", chatWidth: 720 }));
  it("survives a throwing storage", () => {
    const boom = { getItem: () => { throw new Error("SecurityError"); } };
    expect(loadLayout(boom)).toEqual({ mode: "both", chatWidth: DEFAULT_CHAT_WIDTH });
    expect(loadLayout(null)).toEqual({ mode: "both", chatWidth: DEFAULT_CHAT_WIDTH });
  });
});

describe("saveLayout", () => {
  it("writes JSON under the key and never throws", () => {
    const store: Record<string, string> = {};
    saveLayout({ setItem: (k, v) => { store[k] = v; } }, { mode: "chat", chatWidth: 500 });
    expect(JSON.parse(store[STORAGE_KEY])).toEqual({ mode: "chat", chatWidth: 500 });
    expect(() => saveLayout({ setItem: () => { throw new Error("quota"); } }, { mode: "chat", chatWidth: 500 })).not.toThrow();
    expect(() => saveLayout(null, { mode: "chat", chatWidth: 500 })).not.toThrow();
  });
});

describe("effectiveMode", () => {
  it("no PDF → chat; narrow both → chat", () => {
    expect(effectiveMode("both", false, false)).toBe("chat");
    expect(effectiveMode("pdf", false, false)).toBe("chat");
    expect(effectiveMode("both", true, true)).toBe("chat");
    expect(effectiveMode("pdf", true, true)).toBe("pdf");
    expect(effectiveMode("both", true, false)).toBe("both");
  });
});
