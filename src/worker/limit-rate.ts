import { env } from "cloudflare:workers";
import { createMiddleware } from "hono/factory";
import { rateLimitKey } from "./rate-limit-key.ts";

// Workers Rate Limiting は、Cloudflare のロケーションごとの近似値で、厳密な上限ではない
export function limitRate(
  limiter:
    | "OPEN_POT_LIMITER"
    | "READ_POT_LIMITER"
    | "JOIN_POT_LIMITER"
    | "WS_POT_LIMITER"
    | "CARD_LIMITER",
) {
  return createMiddleware(async (c, next) => {
    const { success } = await env[limiter].limit({
      key: rateLimitKey(c.req.header("cf-connecting-ip")),
    });
    if (!success) {
      return c.json({ error: "Too Many Requests" }, 429);
    }
    await next();
  });
}
