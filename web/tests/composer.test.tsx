// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Composer } from "@/components/composer";

function setup(pending = false, value = "Bài nói gì?") {
  const onSend = vi.fn();
  const onStop = vi.fn();
  const onChange = vi.fn();
  render(<Composer value={value} onChange={onChange} onSend={onSend} onStop={onStop} pending={pending} disabled={false} />);
  return { onSend, onStop, box: screen.getByRole("textbox") };
}

describe("Composer", () => {
  it("Enter sends, Shift+Enter does not", () => {
    const { onSend, box } = setup();
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onSend).toHaveBeenCalledTimes(1);
  });
  it("does not send while an IME composition is active (Vietnamese typing)", () => {
    const { onSend, box } = setup();
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    fireEvent.keyDown(box, { key: "Enter", keyCode: 229 });
    expect(onSend).not.toHaveBeenCalled();
  });
  it("shows Stop while pending", () => {
    const { onStop } = setup(true);
    fireEvent.click(screen.getByRole("button", { name: "Dừng" }));
    expect(onStop).toHaveBeenCalled();
  });
  it("shows a message instead of silently dropping a too-short question", () => {
    const { onSend, box } = setup(false, "ab");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Câu hỏi quá ngắn.");
  });

  it("hien so cau con lai va khoa nut gui khi het luot", () => {
    const onSend = vi.fn();
    render(<Composer value="Câu hỏi đủ dài" onChange={() => {}} onSend={onSend} onStop={() => {}} pending={false} disabled={false} remaining={{ left: 0, limit: 10 }} />);
    expect(screen.getByText("Bạn đã dùng hết 10 câu hỏi hôm nay. Lượt mới có lúc 0 giờ.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gửi" })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
  });
  it("hien Con N cau hom nay khi con luot; admin (null) khong hien", () => {
    const { rerender } = render(<Composer value="" onChange={() => {}} onSend={() => {}} onStop={() => {}} pending={false} disabled={false} remaining={{ left: 7, limit: 10 }} />);
    expect(screen.getByText("Còn 7/10 câu hôm nay")).toBeInTheDocument();
    rerender(<Composer value="" onChange={() => {}} onSend={() => {}} onStop={() => {}} pending={false} disabled={false} remaining={{ left: null, limit: 10 }} />);
    expect(screen.queryByText(/câu hôm nay/)).toBeNull();
  });
});
