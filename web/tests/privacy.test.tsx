// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Privacy from "@/app/quyen-rieng-tu/page";

describe("privacy page", () => {
  it("says arXiv title and id appear on the public intro page, uploaded PDFs never do", () => {
    const { container } = render(<Privacy />);
    const text = container.textContent ?? "";
    expect(text).toContain("tên bài và mã arXiv của bài nhập từ arXiv được hiện trên trang giới thiệu công khai");
    expect(text).toContain("bài tải lên bằng PDF thì không bao giờ hiện ở đó");
  });
});
