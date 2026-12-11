import { env } from "cloudflare:workers";
import { signIn } from "@test/worker/sign-in.ts";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { requireUser } from "@/worker/auth/require-user.ts";

const app = new Hono().use(requireUser).get("/", (c) => c.json({ userId: c.get("userId") }));

beforeEach(async () => {
  await env.DB.exec("DELETE FROM user");
});

describe("ログインを必須にする経路", () => {
  it("未ログインは 401 を返す", async () => {
    const response = await app.request("/");

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
  });

  it("ログイン中は、そのユーザーの ID を使える", async () => {
    const { cookie } = await signIn("github");

    const response = await app.request("/", { headers: { Cookie: cookie } });

    const user = await env.DB.prepare("SELECT id FROM user").first<{ id: string }>();
    expect(await response.json()).toEqual({ userId: user?.id });
  });

  it("DB の有効期限だけを延ばさない", async () => {
    const { cookie } = await signIn("github");
    const expiresAt = Date.now() + 28 * 24 * 60 * 60 * 1000;
    await env.DB.prepare("UPDATE session SET expires_at = ?").bind(expiresAt).run();

    await app.request("/", { headers: { Cookie: cookie } });

    expect(await env.DB.prepare("SELECT expires_at FROM session").first()).toEqual({
      expires_at: expiresAt,
    });
  });
});
