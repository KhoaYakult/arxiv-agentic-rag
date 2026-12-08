// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReadingLayout } from "@/components/reading-layout";

const setCap = vi.fn();
const releaseCap = vi.fn();

beforeEach(() => {
  setCap.mockReset();
  releaseCap.mockReset();
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    width: 1400, left: 0, right: 1400, top: 0, bottom: 800, height: 800, x: 0, y: 0, toJSON: () => ({}),
  } as DOMRect);
  Element.prototype.setPointerCapture = setCap;
  Element.prototype.releasePointerCapture = releaseCap;
});
afterEach(() => vi.restoreAllMocks());

function setup(mode: "chat" | "both" | "pdf", chatWidth = 600, animate = true) {
  const onChatWidth = vi.fn();
  render(
    <ReadingLayout
      mode={mode}
      chatWidth={chatWidth}
      onChatWidth={onChatWidth}
      chat={<p>khung chat</p>}
      pdf={<p>khung pdf</p>}
      animate={animate}
    />,
  );
  return onChatWidth;
}

describe("ReadingLayout: splitter (mode both)", () => {
  it("co separator voi gia tri hien tai va gioi han theo container", () => {
    setup("both");
    const sep = screen.getByRole("separator");
    expect(sep).toHaveAttribute("aria-valuenow", "600");
    expect(sep).toHaveAttribute("aria-valuemin", "360");
    expect(sep).toHaveAttribute("aria-valuemax", "1020");
    expect(sep).toHaveAttribute("tabindex", "0");
  });

  it("phim mui ten +-24, Shift +-96, double-click ve 600", () => {
    const onChatWidth = setup("both");
    const sep = screen.getByRole("separator");
    fireEvent.keyDown(sep, { key: "ArrowRight" });
    expect(onChatWidth).toHaveBeenLastCalledWith(624);
    fireEvent.keyDown(sep, { key: "ArrowLeft", shiftKey: true });
    expect(onChatWidth).toHaveBeenLastCalledWith(504);
    fireEvent.doubleClick(sep);
    expect(onChatWidth).toHaveBeenLastCalledWith(600);
  });

  it("keo: pointer capture, kep trong [360, container-380], pointerup dung keo", () => {
    const onChatWidth = setup("both");
    const sep = screen.getByRole("separator");
    fireEvent.pointerDown(sep, { pointerId: 7, clientX: 600 });
    expect(setCap).toHaveBeenCalledWith(7);
    fireEvent.pointerMove(sep, { pointerId: 7, clientX: 100 });
    expect(onChatWidth).toHaveBeenLastCalledWith(360);
    fireEvent.pointerMove(sep, { pointerId: 7, clientX: 1300 });
    expect(onChatWidth).toHaveBeenLastCalledWith(1020);
    fireEvent.pointerUp(sep, { pointerId: 7, clientX: 1300 });
    onChatWidth.mockClear();
    fireEvent.pointerMove(sep, { pointerId: 7, clientX: 700 });
    expect(onChatWidth).not.toHaveBeenCalled();
  });

  it("lostpointercapture cung ket thuc keo", () => {
    const onChatWidth = setup("both");
    const sep = screen.getByRole("separator");
    fireEvent.pointerDown(sep, { pointerId: 1, clientX: 600 });
    fireEvent(sep, new Event("lostpointercapture", { bubbles: true }));
    fireEvent.pointerMove(sep, { pointerId: 1, clientX: 700 });
    expect(onChatWidth).not.toHaveBeenCalled();
  });

  it("dang keo: cot chat khong co transition; tha ra thi co lai", () => {
    setup("both");
    const sep = screen.getByRole("separator");
    const col = screen.getByTestId("chat-column");
    expect(col.style.transition).toContain("flex-basis");
    fireEvent.pointerDown(sep, { pointerId: 1, clientX: 600 });
    expect(col.style.transition).toBe("none");
    fireEvent.pointerUp(sep, { pointerId: 1 });
    expect(col.style.transition).toContain("flex-basis");
  });

  it("animate=false: khong cot nao co transition (lan ve dau); bat lai thi co", () => {
    setup("both", 600, false);
    expect(screen.getByTestId("chat-column").style.transition).toBe("none");
    expect(screen.getByTestId("pdf-column").style.transition).toBe("none");
  });

  it("chieu rong luu vuot gioi han: chi ep luc ve, KHONG goi onChatWidth (khong luu gia tri bi ep)", () => {
    const onChatWidth = setup("both", 1100);
    // container 1400 -> max 1020
    expect(screen.getByTestId("chat-column").style.flex).toContain("1020px");
    expect(screen.getByRole("separator")).toHaveAttribute("aria-valuenow", "1020");
    expect(onChatWidth).not.toHaveBeenCalled();
  });

  it("resize cua so xuong container nho: ep khi ve, khong goi onChatWidth", () => {
    const onChatWidth = setup("both", 900);
    expect(screen.getByTestId("chat-column").style.flex).toContain("900px");
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      width: 1000, left: 0, right: 1000, top: 0, bottom: 800, height: 800, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect);
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(screen.getByTestId("chat-column").style.flex).toContain("620px");
    expect(onChatWidth).not.toHaveBeenCalled();
  });

  it("phim mui ten buoc tu chieu rong dang hien (da ep), khong tu gia tri luu", () => {
    const onChatWidth = setup("both", 1100);
    fireEvent.keyDown(screen.getByRole("separator"), { key: "ArrowLeft" });
    expect(onChatWidth).toHaveBeenLastCalledWith(996);
  });

  it("duong ke thanh keo: khong chuyen dong chieu rong (chi mau / scaleX)", () => {
    setup("both");
    const line = screen.getByRole("separator").firstElementChild as HTMLElement;
    expect(line.className).not.toContain("width");
    expect(line.className).not.toMatch(/(group-hover:|group-focus-visible:)w-/); // chieu rong co dinh 2 px
  });
});

describe("ReadingLayout: che do", () => {
  it("chat: khong co separator, cot pdf inert va trong suot", () => {
    setup("chat");
    expect(screen.queryByRole("separator")).toBeNull();
    const pdf = screen.getByTestId("pdf-column");
    expect(pdf).toHaveAttribute("inert");
    expect(pdf).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("chat-column")).not.toHaveAttribute("inert");
    expect(screen.getByTestId("chat-column").style.flex).toContain("100%");
  });

  it("pdf: cot chat aria-hidden + inert, khong co separator", () => {
    setup("pdf");
    const chat = screen.getByTestId("chat-column");
    expect(chat).toHaveAttribute("aria-hidden", "true");
    expect(chat).toHaveAttribute("inert");
    expect(screen.queryByRole("separator")).toBeNull();
    expect(screen.getByTestId("pdf-column")).not.toHaveAttribute("inert");
  });

  it("both: ca hai cot hien, chat co flex-basis = chatWidth", () => {
    setup("both", 700);
    expect(screen.getByTestId("chat-column").style.flex).toContain("700px");
    expect(screen.getByTestId("chat-column")).not.toHaveAttribute("aria-hidden");
    expect(screen.getByTestId("pdf-column")).not.toHaveAttribute("inert");
    expect(screen.getByText("khung chat")).toBeInTheDocument();
    expect(screen.getByText("khung pdf")).toBeInTheDocument();
  });
});
