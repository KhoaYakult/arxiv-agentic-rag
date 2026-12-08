import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "../app/globals.css"), "utf8");

describe("motion tokens", () => {
  it("defines the shared easing and durations", () => {
    expect(css).toContain("--ease: cubic-bezier(0.22, 1, 0.36, 1)");
    expect(css).toContain("--t-micro: 120ms");
    expect(css).toContain("--t-short: 220ms");
    expect(css).toContain("--t-long: 420ms");
  });
  it("has the utilities and a reduced-motion block", () => {
    for (const c of [".rise", ".press", ".fill-bar", ".sweep"]) expect(css).toContain(c);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce/);
  });
  it("never animates everything", () => {
    expect(css).not.toMatch(/transition:\s*all/);
    expect(css).not.toContain("transition-all");
  });
});
