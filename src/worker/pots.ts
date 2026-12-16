import { env, exports } from "cloudflare:workers";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import * as z from "zod";
import { drawnCardPolicies, parsePotSettings } from "../shared/pot-settings.ts";
import { parseUserName } from "../shared/user-name.ts";
import { auth } from "./auth/auth.ts";
import { createGuestToken, createInviteToken, digestGuestToken } from "./pot/tokens.ts";
import type { PotHost } from "./pot.ts";
import { rateLimitKey } from "./rate-limit-key.ts";

// 設定の4項目とニックネーム（最大40単位）は、JSON のエスケープを含めても1KB に収まる。余裕を見て2KB
const limitBody = bodyLimit({
  maxSize: 2 * 1024,
  onError: (c) => c.json({ error: "Content Too Large" }, 413),
});

// Workers Rate Limiting は、Cloudflare のロケーションごとの近似値で、厳密な上限ではない
function limitRate(limiter: "OPEN_POT_LIMITER" | "READ_POT_LIMITER") {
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

// 本文を読む前に数えるのは、不正な本文でも、鍋を開こうとした回数に入れるため
const limitOpenRate = limitRate("OPEN_POT_LIMITER");

const limitReadRate = limitRate("READ_POT_LIMITER");

const openBody = z.strictObject({
  capacity: z.number(),
  rounds: z.number(),
  handSize: z.number(),
  drawnCards: z.enum(drawnCardPolicies),
  nickname: z.string().optional(),
});

// 形式を先に見るのは、明らかに違う値で DO の名前空間を呼ばないため。
// 形式が合っても、この名前空間の ID とは限らず、idFromString が例外を投げるので、それも 404 にする
const potIdPattern = /^[0-9a-f]{64}$/;

function findPot(potId: string) {
  if (!potIdPattern.test(potId)) {
    return undefined;
  }
  try {
    return exports.Pot.get(exports.Pot.idFromString(potId));
  } catch {
    return undefined;
  }
}

const guestCookieName = (potId: string) => `guest-${potId}`;

// 経路を鍋ごとに絞るのは、ほかの鍋の API にゲストトークンを渡さないため
const guestCookiePath = (potId: string) => `/api/pots/${potId}`;

const guestCookieMaxAgeSeconds = 24 * 60 * 60;

const badRequest = (c: Context) => c.json({ error: "Bad Request" }, 400);

const notFound = (c: Context) => c.json({ error: "Not Found" }, 404);

async function getUser(headers: Headers) {
  // 延長しないのは、require-user.ts と同じ理由（延びた Cookie を返さないまま DB の期限だけが延びるため）
  const session = await auth.api.getSession({ headers, query: { disableRefresh: true } });
  return session?.user;
}

async function readOpenBody(c: Context) {
  // catch するのは、JSON として読めない本文で例外になり、400 でなく 500 になるため
  const body = await c.req.json().catch(() => undefined);
  const shape = openBody.safeParse(body);
  return shape.success ? shape.data : undefined;
}

type ResolvedHost = { host: PotHost; guestToken?: string };

// ログイン中にニックネームが来ても、表示名を使う。ログイン状態は、画面の表示より後に変わりうるため
async function resolveHost(
  user: { id: string; name: string } | undefined,
  nickname: string | undefined,
): Promise<ResolvedHost | undefined> {
  if (user) {
    return { host: { kind: "user", userId: user.id, nickname: user.name } };
  }
  const parsed = parseUserName(nickname ?? "");
  if (!("name" in parsed)) {
    return undefined;
  }
  const guestToken = createGuestToken();
  return {
    host: {
      kind: "guest",
      guestTokenDigest: await digestGuestToken(guestToken),
      nickname: parsed.name,
    },
    guestToken,
  };
}

export const pots = new Hono()
  .post("/", limitOpenRate, limitBody, async (c) => {
    const body = await readOpenBody(c);
    const parsedSettings = body && parsePotSettings(body);
    if (!body || !parsedSettings || "errors" in parsedSettings) {
      return badRequest(c);
    }
    const resolved = await resolveHost(await getUser(c.req.raw.headers), body.nickname);
    if (!resolved) {
      return badRequest(c);
    }
    const inviteToken = createInviteToken();
    const stub = exports.Pot.getByName(inviteToken);
    const opened = await stub.open({
      inviteToken,
      settings: parsedSettings.settings,
      host: resolved.host,
    });
    if (opened === "alreadyOpened") {
      // 128 ビットの乱数が衝突することは、実際には起きない。起きたら、他人の鍋に入らないよう、開かずに失敗にする
      throw new Error("invite token collision");
    }
    const potId = stub.id.toString();
    if (resolved.guestToken) {
      setCookie(c, guestCookieName(potId), resolved.guestToken, {
        path: guestCookiePath(potId),
        httpOnly: true,
        secure: new URL(c.req.url).protocol === "https:",
        sameSite: "Strict",
        maxAge: guestCookieMaxAgeSeconds,
      });
    }
    return c.json({ potId }, 201);
  })
  .get("/:potId", limitReadRate, async (c) => {
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    if (!pot) {
      return notFound(c);
    }
    const user = await getUser(c.req.raw.headers);
    // 奉行以外にも、存在しない鍋にも同じ 404 を返すのは、鍋の存在を知らせないため
    const view = await pot.getHostView({
      userId: user?.id,
      guestToken: getCookie(c, guestCookieName(potId)),
    });
    return view ? c.json(view) : notFound(c);
  });
