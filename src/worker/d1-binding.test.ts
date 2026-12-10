import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("D1", () => {
  it("DB に問い合わせられる", async () => {
    const row = await env.DB.prepare("SELECT 1 AS one").first<{ one: number }>();

    expect(row).toEqual({ one: 1 });
  });
});
