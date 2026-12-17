import { exports } from "cloudflare:workers";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import * as z from "zod";
import { drawnCardPolicies, inviteTokenPattern, parsePotSettings } from "../shared/pot-settings.ts";
import { parseUserName } from "../shared/user-name.ts";
import { auth } from "./auth/auth.ts";
import { limitRate } from "./limit-rate.ts";
import {
  createGuestToken,
  createInviteToken,
  digestGuestToken,
  guestTokenPattern,
} from "./pot/tokens.ts";
import { type PotParticipant, potGuestTokenHeader, potUserIdHeader } from "./pot.ts";

// 設定の4項目とニックネーム（最大40単位）、参加の招待トークン（33文字）は、JSON のエスケープを含めても1KB に収まる。余裕を見て2KB
const limitBody = bodyLimit({
  maxSize: 2 * 1024,
  onError: (c) => c.json({ error: "Content Too Large" }, 413),
});

// 本文を読む前に数えるのは、不正な本文でも、鍋を開こうとした回数に入れるため
const limitOpenRate = limitRate("OPEN_POT_LIMITER");

const limitReadRate = limitRate("READ_POT_LIMITER");

const limitJoinRate = limitRate("JOIN_POT_LIMITER");

const limitWebSocketRate = limitRate("WS_POT_LIMITER");

const joinBody = z.strictObject({
  inviteToken: z.string().regex(inviteTokenPattern),
  nickname: z.string().optional(),
});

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

const conflict = (c: Context) => c.json({ error: "Conflict" }, 409);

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

async function readJoinBody(c: Context) {
  const body = await c.req.json().catch(() => undefined);
  const shape = joinBody.safeParse(body);
  return shape.success ? shape.data : undefined;
}

type ResolvedParticipant = { participant: PotParticipant; guestToken?: string };

// ログイン中にニックネームが来ても、表示名を使う。ログイン状態は、画面の表示より後に変わりうるため
async function resolveParticipant(
  user: { id: string; name: string } | undefined,
  nickname: string | undefined,
): Promise<ResolvedParticipant | undefined> {
  if (user) {
    return { participant: { kind: "user", userId: user.id, nickname: user.name } };
  }
  const parsed = parseUserName(nickname ?? "");
  if (!("name" in parsed)) {
    return undefined;
  }
  const guestToken = createGuestToken();
  return {
    participant: {
      kind: "guest",
      guestTokenDigest: await digestGuestToken(guestToken),
      nickname: parsed.name,
    },
    guestToken,
  };
}

function setGuestCookie(c: Context, potId: string, guestToken: string) {
  setCookie(c, guestCookieName(potId), guestToken, {
    path: guestCookiePath(potId),
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Strict",
    maxAge: guestCookieMaxAgeSeconds,
  });
}

export const pots = new Hono()
  .post("/", limitOpenRate, limitBody, async (c) => {
    const body = await readOpenBody(c);
    const parsedSettings = body && parsePotSettings(body);
    if (!body || !parsedSettings || "errors" in parsedSettings) {
      return badRequest(c);
    }
    const resolved = await resolveParticipant(await getUser(c.req.raw.headers), body.nickname);
    if (!resolved) {
      return badRequest(c);
    }
    const inviteToken = await createInviteToken();
    const stub = exports.Pot.getByName(inviteToken);
    const opened = await stub.open({
      inviteToken,
      settings: parsedSettings.settings,
      host: resolved.participant,
    });
    if (opened === "alreadyOpened") {
      // 128 ビットの乱数が衝突することは、実際には起きない。起きたら、他人の鍋に入らないよう、開かずに失敗にする
      throw new Error("invite token collision");
    }
    const potId = stub.id.toString();
    if (resolved.guestToken) {
      setGuestCookie(c, potId, resolved.guestToken);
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
    // 参加していない人にも、存在しない鍋にも同じ 404 を返すのは、鍋の存在を知らせないため
    const view = await pot.getView({
      userId: user?.id,
      guestToken: getCookie(c, guestCookieName(potId)),
    });
    return view ? c.json(view) : notFound(c);
  })
  .get("/:potId/ws", limitWebSocketRate, async (c) => {
    if (c.req.header("Upgrade") !== "websocket") {
      return c.json({ error: "Upgrade Required" }, 426);
    }
    // Origin なしも断るのは、ブラウザは WebSocket の接続に必ず付けるため。
    // 付けない相手は、他のサイトの検査を迂回するブラウザ以外の呼び出しで、この画面からは来ない
    if (c.req.header("Origin") !== new URL(c.req.url).origin) {
      return c.json({ error: "Forbidden" }, 403);
    }
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    if (!pot) {
      return notFound(c);
    }
    const user = await getUser(c.req.raw.headers);
    const cookieToken = getCookie(c, guestCookieName(potId));
    // 形の違う値を捨てるのは、Cookie は URI デコードされて返り、不正な文字がヘッダーに入ると Headers.set が例外（500）になるため
    const guestToken = cookieToken && guestTokenPattern.test(cookieToken) ? cookieToken : undefined;
    // pot.fetch に c.req.raw を渡さないのは、利用者が付けた x-pot-user-id を、DO が信じてしまうため
    const headers = new Headers({ Upgrade: "websocket" });
    if (user) {
      headers.set(potUserIdHeader, user.id);
    }
    if (guestToken) {
      headers.set(potGuestTokenHeader, guestToken);
    }
    return pot.fetch(new Request(c.req.url, { headers }));
  })
  .post("/:potId/members", limitJoinRate, limitBody, async (c) => {
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    if (!pot) {
      return notFound(c);
    }
    const body = await readJoinBody(c);
    if (!body) {
      return badRequest(c);
    }
    const user = await getUser(c.req.raw.headers);
    // 参加済みを先に見るのは、ゲストが同じ端末で開き直したときに、ニックネームがなくても、新しい参加者を作らず部屋へ戻すため
    const existing = await pot.getView({
      userId: user?.id,
      guestToken: getCookie(c, guestCookieName(potId)),
    });
    if (existing) {
      return c.json({ potId });
    }
    const resolved = await resolveParticipant(user, body.nickname);
    if (!resolved) {
      return badRequest(c);
    }
    const result = await pot.join({
      inviteToken: body.inviteToken,
      participant: resolved.participant,
    });
    if (result === "notFound") {
      return notFound(c);
    }
    if (result === "full" || result === "started") {
      return conflict(c);
    }
    if (result === "joined" && resolved.guestToken) {
      setGuestCookie(c, potId, resolved.guestToken);
    }
    return c.json({ potId }, result === "joined" ? 201 : 200);
  });
