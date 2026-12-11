import { exports } from "cloudflare:workers";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { apiHeaders } from "@/worker/api-headers.ts";

const expected = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

describe("API のレスポンスのヘッダー", () => {
  it.each([
    ["GET", "/api/health", 200],
    ["GET", "/api/unknown", 404],
    ["POST", "/api/health", 405],
  ])(
    "%s %s（%i）にキャッシュと MIME 推定を禁じるヘッダーを付ける",
    async (method, path, status) => {
      const response = await exports.default.fetch(`http://example.com${path}`, {
        method,
        headers: { Origin: "http://example.com" },
      });

      expect(response.status).toBe(status);
      expect(Object.fromEntries(response.headers)).toMatchObject(expected);
    },
  );

  it("処理中の例外で返す 500 にも付ける", async () => {
    const app = new Hono().use(apiHeaders).get("/", () => {
      throw new Error("失敗");
    });
    app.onError((_error, c) => c.json({ error: "Internal Server Error" }, 500));

    const response = await app.request("/");

    expect(response.status).toBe(500);
    expect(Object.fromEntries(response.headers)).toMatchObject(expected);
  });

  it("WebSocket への切り替えでは、接続を保ったまま返す", async () => {
    const app = new Hono().use(apiHeaders).get("/", () => {
      const [client] = Object.values(new WebSocketPair());
      return new Response(null, { status: 101, webSocket: client });
    });

    const response = await app.request("/");

    expect(response.status).toBe(101);
    expect(response.webSocket).toBeTruthy();
  });
});
