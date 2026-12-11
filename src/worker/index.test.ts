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
      headers: { Origin: "http://example.com" },
    });

    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET, HEAD");
    expect(await response.json()).toEqual({ error: "Method Not Allowed" });
  });
});

describe("HEAD /api/health", () => {
  it("GET と同じく 200 を返す", async () => {
    const response = await exports.default.fetch("http://example.com/api/health", {
      method: "HEAD",
    });

    expect(response.status).toBe(200);
  });
});

describe("未定義の API", () => {
  it("404 を JSON で返す", async () => {
    const response = await exports.default.fetch("http://example.com/api/unknown");

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not Found" });
  });
});

describe("別のオリジンからのフォーム送信", () => {
  it("403 で拒否する", async () => {
    const response = await exports.default.fetch("http://example.com/api/health", {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Forbidden" });
  });
});
