import { describe, expect, it } from "vitest";
import { isSecureBaseUrl } from "@/worker/secure-cookie.ts";

describe("Cookie に Secure を付けるかの判定", () => {
  it("公開するオリジンが https なら Secure を付ける", () => {
    expect(isSecureBaseUrl("https://botsunabe.example.workers.dev")).toBe(true);
  });

  it("公開するオリジンが http（開発）なら Secure を付けない", () => {
    expect(isSecureBaseUrl("http://localhost:5173")).toBe(false);
  });
});
