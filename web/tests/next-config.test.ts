import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

describe("next.config redirects", () => {
  it("/login cu chuyen ve trang chu (dang nhap Google nam o do)", async () => {
    const redirects = await nextConfig.redirects!();
    expect(redirects).toContainEqual({ source: "/login", destination: "/", permanent: false });
  });
});
