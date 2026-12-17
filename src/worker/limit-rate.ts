import { env } from "cloudflare:workers";
import { createMiddleware } from "hono/factory";
import { rateLimitKey } from "./rate-limit-key.ts";

// 手書きのユニオンにしないのは、バインディングを足すたびに、ここも直す必要が出るため
type LimiterName = Extract<keyof Env, `${string}_LIMITER`>;

// Workers Rate Limiting は、Cloudflare のロケーションごとの近似値で、厳密な上限ではない
export function limitRate(limiter: LimiterName) {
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
