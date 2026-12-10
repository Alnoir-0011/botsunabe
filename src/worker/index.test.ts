import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("GET /api/health", () => {
  it("稼働中であることを JSON で返す", async () => {
    const response = await exports.default.fetch("http://example.com/api/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
});

describe("GET 以外の /api/health", () => {
  it("405 と受け付けるメソッドを返す", async () => {
    const response = await exports.default.fetch("http://example.com/api/health", {
      method: "POST",
    });

    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET, HEAD");
  });
});

describe("未定義の API", () => {
  it("404 を返す", async () => {
    const response = await exports.default.fetch("http://example.com/api/unknown");

    expect(response.status).toBe(404);
  });
});
