// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewChatButton } from "@/components/new-chat-button";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("NewChatButton", () => {
  it("tooltip an luc dau; hover 799 ms van an, 800 ms hien", () => {
    render(<NewChatButton onClick={() => {}} />);
    const tip = screen.getByRole("tooltip");
    expect(tip).not.toBeVisible();
    fireEvent.mouseEnter(screen.getByRole("button").parentElement!);
    act(() => void vi.advanceTimersByTime(799));
    expect(tip).not.toBeVisible();
    act(() => void vi.advanceTimersByTime(1));
    expect(tip).toBeVisible();
    expect(tip).toHaveTextContent("Bắt đầu cuộc trò chuyện mới về bài này. Cuộc cũ vẫn được lưu.");
  });

  it("roi chuot truoc 800 ms thi khong hien", () => {
    render(<NewChatButton onClick={() => {}} />);
    const wrap = screen.getByRole("button").parentElement!;
    fireEvent.mouseEnter(wrap);
    act(() => void vi.advanceTimersByTime(500));
    fireEvent.mouseLeave(wrap);
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByRole("tooltip")).not.toBeVisible();
  });

  it("focus: hien ngay; blur: an; Escape: an", () => {
    render(<NewChatButton onClick={() => {}} />);
    const btn = screen.getByRole("button");
    fireEvent.focus(btn);
    expect(screen.getByRole("tooltip")).toBeVisible();
    fireEvent.keyDown(btn, { key: "Escape" });
    expect(screen.getByRole("tooltip")).not.toBeVisible();
    fireEvent.focus(btn);
    fireEvent.blur(btn);
    expect(screen.getByRole("tooltip")).not.toBeVisible();
  });

  it("nut co aria-label, aria-describedby tro toi tooltip, bam goi onClick", () => {
    const onClick = vi.fn();
    render(<NewChatButton onClick={onClick} />);
    const btn = screen.getByRole("button", { name: "Cuộc trò chuyện mới" });
    expect(btn).toHaveAttribute("aria-describedby", screen.getByRole("tooltip").id);
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
