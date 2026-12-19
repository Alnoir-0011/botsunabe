import { env, exports } from "cloudflare:workers";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import * as z from "zod";
import { type CardInput, parseCard } from "../shared/card.ts";
import { type HandoverView, uuidPattern } from "../shared/pot-hand.ts";
import {
  drawnCardPolicies,
  inviteTokenPattern,
  parsePotSettings,
  potLimits,
} from "../shared/pot-settings.ts";
import { seasoningIds } from "../shared/seasoning.ts";
import { parseUserName } from "../shared/user-name.ts";
import { auth } from "./auth/auth.ts";
import { cardBody, limitCardBody, readCardInput } from "./card-input.ts";
import * as schema from "./db/schema.ts";
import { limitRate } from "./limit-rate.ts";
import {
  createGuestToken,
  createInviteToken,
  digestGuestToken,
  guestTokenPattern,
} from "./pot/tokens.ts";
import {
  type NewHandCard,
  type PotCredential,
  type PotParticipant,
  potGuestTokenHeader,
  potUserIdHeader,
} from "./pot.ts";
import { isSecureBaseUrl } from "./secure-cookie.ts";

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

// 札の3項目は、JSON のエスケープを含めても1枚で4KB に収まる（cards.ts）。持ち込み枚数の上限の7枚で、余裕を見て32KB
const limitHandBody = bodyLimit({
  maxSize: 32 * 1024,
  onError: (c) => c.json({ error: "Content Too Large" }, 413),
});

// 読み出しでなく書き込みとして数えるのは、持ち込みと外すの繰り返しで、鍋の DO を叩き続けられないようにするため
const limitCardRate = limitRate("CARD_LIMITER");

// 開始と札を引く操作を札の操作と分けるのは、cloudflare.config.ts の POT_ACTION_LIMITER と同じ理由
const limitPotActionRate = limitRate("POT_ACTION_LIMITER");

const maxHandSize = potLimits.handSize.max;

// 札を引く操作（{ position }）と味付けの投票（{ seasoning }）は、本文が1項目だけなので、256バイトで足りる
const limitActionBody = bodyLimit({
  maxSize: 256,
  onError: (c) => c.json({ error: "Content Too Large" }, 413),
});

const voteBody = z.strictObject({ seasoning: z.enum(seasoningIds) });

const drawBody = z.strictObject({
  position: z
    .number()
    .int()
    .min(0)
    .max(maxHandSize - 1),
});

// 2つの形を1つの本文にするのは、API の経路を分けても、ログインの有無で受ける形が決まるため
const bringBody = z.union([
  z.strictObject({ cardIds: z.array(z.string().regex(uuidPattern)).min(1).max(maxHandSize) }),
  z.strictObject({ cards: z.array(cardBody).min(1).max(maxHandSize) }),
]);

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

const forbidden = (c: Context) => c.json({ error: "Forbidden" }, 403);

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

async function readDrawBody(c: Context) {
  const body = await c.req.json().catch(() => undefined);
  const shape = drawBody.safeParse(body);
  return shape.success ? shape.data : undefined;
}

async function readVoteBody(c: Context) {
  const body = await c.req.json().catch(() => undefined);
  const shape = voteBody.safeParse(body);
  return shape.success ? shape.data : undefined;
}

async function readJoinBody(c: Context) {
  const body = await c.req.json().catch(() => undefined);
  const shape = joinBody.safeParse(body);
  return shape.success ? shape.data : undefined;
}

async function readBringBody(c: Context) {
  const body = await c.req.json().catch(() => undefined);
  const shape = bringBody.safeParse(body);
  return shape.success ? shape.data : undefined;
}

// ログイン中はゲストの Cookie を渡さない。共用の端末に残った別人のゲストの Cookie で、その参加者として扱われないため。
// 形の違う Cookie を捨てるのは、Cookie は URI デコードされて返り、不正な文字がヘッダーに入ると Headers.set が例外（500）になるため
async function getCredential(c: Context, potId: string): Promise<PotCredential> {
  const user = await getUser(c.req.raw.headers);
  if (user) {
    return { userId: user.id };
  }
  return { guestToken: getGuestToken(c, potId) };
}

// 他人の札と存在しない札を区別しないのは、他人の札の存在を知らせないため
async function readStashCards(
  userId: string,
  cardIds: string[],
): Promise<NewHandCard[] | undefined> {
  const rows = await drizzle(env.DB, { schema })
    .select()
    .from(schema.card)
    .where(and(eq(schema.card.ownerId, userId), inArray(schema.card.id, cardIds)));
  if (rows.length !== cardIds.length) {
    return undefined;
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  return cardIds.flatMap((id) => {
    const row = byId.get(id);
    return row
      ? [
          {
            sourceCardId: row.id,
            title: row.title,
            description: row.description,
            reason: row.reason,
          },
        ]
      : [];
  });
}

function parseNewCards(inputs: Record<"title" | "description" | "reason", string>[]) {
  const cards: NewHandCard[] = [];
  for (const input of inputs) {
    const parsed = parseCard(input);
    if (!("card" in parsed)) {
      return undefined;
    }
    cards.push({ ...parsed.card, sourceCardId: null });
  }
  return cards;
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

// 形の違う Cookie を捨てるのは、getCredential の説明のとおり。
// ログイン中も読むのは、引き継ぎ（F-13）が、ログイン後の画面で、ゲストだった自分の札を扱うため
function getGuestToken(c: Context, potId: string): string | undefined {
  const cookieToken = getCookie(c, guestCookieName(potId));
  return cookieToken && guestTokenPattern.test(cookieToken) ? cookieToken : undefined;
}

function setGuestCookie(c: Context, potId: string, guestToken: string) {
  setCookie(c, guestCookieName(potId), guestToken, {
    path: guestCookiePath(potId),
    httpOnly: true,
    secure: isSecureBaseUrl(env.BETTER_AUTH_URL),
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
    // 参加していない人にも、存在しない鍋にも同じ 404 を返すのは、鍋の存在を知らせないため
    const view = await pot.getView(await getCredential(c, potId));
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
    const { userId, guestToken } = await getCredential(c, potId);
    // pot.fetch に c.req.raw を渡さないのは、利用者が付けた x-pot-user-id を、DO が信じてしまうため
    const headers = new Headers({ Upgrade: "websocket" });
    if (userId !== undefined) {
      headers.set(potUserIdHeader, userId);
    }
    if (guestToken !== undefined) {
      headers.set(potGuestTokenHeader, guestToken);
    }
    return pot.fetch(new Request(c.req.url, { headers }));
  })
  // 409 の理由（開始済みと手札不足）を分けて返さないのは、参加の 409 と同じ方針をそろえるため。
  // 奉行以外は、手札の状況を見る前に 403 になるので、手札の状況は奉行にしか分からない
  .post("/:potId/start", limitPotActionRate, async (c) => {
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    if (!pot) {
      return notFound(c);
    }
    const result = await pot.start(await getCredential(c, potId));
    switch (result) {
      case "started":
        return c.body(null, 204);
      case "notFound":
        return notFound(c);
      case "forbidden":
        return forbidden(c);
      case "notReady":
      case "alreadyStarted":
        return conflict(c);
    }
  })
  // 引いた札の位置も中身も返さない（204）。引いた本人にも、どの手札を引いたかを知らせないため。
  // 409 の理由（引き済みと、引ける段階でないこと）を分けないのは、開始の 409 と同じ方針
  .post("/:potId/draw", limitPotActionRate, limitActionBody, async (c) => {
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    if (!pot) {
      return notFound(c);
    }
    const body = await readDrawBody(c);
    if (!body) {
      return badRequest(c);
    }
    const result = await pot.draw(await getCredential(c, potId), body.position);
    switch (result) {
      case "drawn":
        return c.body(null, 204);
      case "notFound":
        return notFound(c);
      case "badPosition":
        return badRequest(c);
      case "notDrawing":
      case "alreadyDrawn":
        return conflict(c);
    }
  })
  // 票の中身は返さない（204）。409 の理由（投票済み、引き終わっていない、確定済み）を分けないのは、引く操作と同じ方針
  .post("/:potId/seasoning-vote", limitPotActionRate, limitActionBody, async (c) => {
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    if (!pot) {
      return notFound(c);
    }
    const body = await readVoteBody(c);
    if (!body) {
      return badRequest(c);
    }
    const result = await pot.vote(await getCredential(c, potId), body.seasoning);
    switch (result) {
      case "voted":
        return c.body(null, 204);
      case "notFound":
        return notFound(c);
      case "notVoting":
      case "alreadyVoted":
        return conflict(c);
    }
  })
  // 409 の理由（焦げていない、煮込み直し済み）を分けないのは、開始と引く操作の 409 と同じ方針
  .post("/:potId/resimmer", limitPotActionRate, limitActionBody, async (c) => {
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    if (!pot) {
      return notFound(c);
    }
    const result = await pot.resimmer(await getCredential(c, potId));
    switch (result) {
      case "started":
        return c.body(null, 204);
      case "notFound":
        return notFound(c);
      case "forbidden":
        return forbidden(c);
      case "notResimmerable":
        return conflict(c);
    }
  })
  // 最終ラウンドのあとは、新しいラウンドでなく結果に移る。どちらも 204 で、画面は配信された状態で切り替わる。
  // 409 の理由（実食前、投票中、すでに進めた）を分けないのは、開始と引く操作の 409 と同じ方針
  .post("/:potId/next-round", limitPotActionRate, limitActionBody, async (c) => {
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    if (!pot) {
      return notFound(c);
    }
    const result = await pot.nextRound(await getCredential(c, potId));
    switch (result) {
      case "advanced":
      case "finished":
        return c.body(null, 204);
      case "notFound":
        return notFound(c);
      case "forbidden":
        return forbidden(c);
      case "notAdvanceable":
        return conflict(c);
    }
  })
  .get("/:potId/hand", limitReadRate, async (c) => {
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    if (!pot) {
      return notFound(c);
    }
    const hand = await pot.getHand(await getCredential(c, potId));
    return hand ? c.json({ hand }) : notFound(c);
  })
  .get("/:potId/used-card", limitReadRate, async (c) => {
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    if (!pot) {
      return notFound(c);
    }
    const found = await pot.getUsedCard(await getCredential(c, potId));
    switch (found.result) {
      case "found":
        return c.json({ used: found.used });
      case "notFound":
        return notFound(c);
      case "notRevealed":
        return conflict(c);
    }
  })
  .post("/:potId/hand", limitCardRate, limitHandBody, async (c) => {
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    if (!pot) {
      return notFound(c);
    }
    const body = await readBringBody(c);
    if (!body) {
      return badRequest(c);
    }
    const credential = await getCredential(c, potId);
    // ログインユーザーが cards を送れないのは、手札置き場に保存されない札が、鍋の中にだけ残らないようにするため。
    // ゲストが cardIds を送れないのは、手札置き場がないため
    let cards: NewHandCard[] | undefined;
    if (credential.userId !== undefined) {
      if (!("cardIds" in body)) {
        return badRequest(c);
      }
      // 重複を断るのは、同じ札を2回選ぶ操作は画面から起きず、起きるなら呼び出し側の誤りのため
      if (new Set(body.cardIds).size !== body.cardIds.length) {
        return badRequest(c);
      }
      cards = await readStashCards(credential.userId, body.cardIds);
      if (!cards) {
        return notFound(c);
      }
    } else {
      if (!("cards" in body)) {
        return badRequest(c);
      }
      cards = parseNewCards(body.cards);
      if (!cards) {
        return badRequest(c);
      }
    }
    const added = await pot.addHand(credential, cards);
    if (added.result === "notFound") {
      return notFound(c);
    }
    if (added.result !== "added") {
      return conflict(c);
    }
    return c.json({ hand: added.hand }, 201);
  })
  .put("/:potId/hand/:handId", limitCardRate, limitCardBody, async (c) => {
    const potId = c.req.param("potId");
    const handId = c.req.param("handId");
    const pot = findPot(potId);
    if (!pot || !uuidPattern.test(handId)) {
      return notFound(c);
    }
    const card = await readCardInput(c);
    if (!card) {
      return badRequest(c);
    }
    const credential = await getCredential(c, potId);
    // 鍋の手札を先に更新するのは、開始後や他人の手札を DO が断れるため。手札置き場の札だけが変わる順にしない。
    // D1 の更新が失敗しても、同じ内容でもう一度送れば、同じ結果になる
    const updated = await pot.updateHand(credential, handId, card);
    if (updated.result === "notFound") {
      return notFound(c);
    }
    if (updated.result === "started") {
      return conflict(c);
    }
    // 変えた項目だけを書くのは、持ち込んだあとに手札置き場で直した別の項目を、手札の古い値で戻さないため
    const changed: Partial<CardInput> = {};
    for (const field of ["title", "description", "reason"] as const) {
      if (updated.previous[field] !== card[field]) {
        changed[field] = card[field];
      }
    }
    if (
      credential.userId !== undefined &&
      updated.sourceCardId !== null &&
      Object.keys(changed).length > 0
    ) {
      // 手札置き場から消された札を作り直さないのは、消したのが本人の意思のため。持ち主で絞るのは、手札の元の札の ID を信じすぎないため
      await drizzle(env.DB, { schema })
        .update(schema.card)
        .set(changed)
        .where(
          and(eq(schema.card.id, updated.sourceCardId), eq(schema.card.ownerId, credential.userId)),
        );
    }
    return c.json({ hand: updated.hand });
  })
  .delete("/:potId/hand/:handId", limitCardRate, async (c) => {
    const potId = c.req.param("potId");
    const handId = c.req.param("handId");
    const pot = findPot(potId);
    if (!pot || !uuidPattern.test(handId)) {
      return notFound(c);
    }
    const result = await pot.removeHand(await getCredential(c, potId), handId);
    if (result === "notFound") {
      return notFound(c);
    }
    return result === "started" ? conflict(c) : c.body(null, 204);
  })
  // Cookie の不一致、引き継ぎ済み、存在しない鍋は、理由を分けずに 404
  .get("/:potId/handover", limitReadRate, async (c) => {
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    const guestToken = getGuestToken(c, potId);
    if (!pot || guestToken === undefined) {
      return notFound(c);
    }
    const found = await pot.getHandover(guestToken);
    switch (found.result) {
      case "found":
        return c.json({ cards: found.titles.map((title) => ({ title })) } satisfies HandoverView);
      case "notFound":
        return notFound(c);
      case "notFinished":
        return conflict(c);
    }
  })
  // 409 の理由（結果になっていない、すでにこの鍋の参加者、札の持ち主の競合）を分けないのは、参加や開始の 409 と同じ方針
  .post("/:potId/handover", limitCardRate, async (c) => {
    const potId = c.req.param("potId");
    const pot = findPot(potId);
    if (!pot) {
      return notFound(c);
    }
    const user = await getUser(c.req.raw.headers);
    if (!user) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    const guestToken = getGuestToken(c, potId);
    if (guestToken === undefined) {
      return notFound(c);
    }
    const result = await pot.claimGuest({ userId: user.id, guestToken });
    switch (result.result) {
      case "claimed":
        deleteCookie(c, guestCookieName(potId), { path: guestCookiePath(potId) });
        return c.json({ count: result.count });
      case "notFound":
        return notFound(c);
      case "notFinished":
      case "alreadyMember":
      case "conflict":
        return conflict(c);
      case "failed":
        return c.json({ error: "Internal Server Error" }, 500);
    }
  })
  // 参加者の行は消さない。引き継がずに離れるゲストが、共用の端末に残した Cookie で、次にログインした人へ札を引き継がせないため、
  // 端末の Cookie だけを消す。DO を呼ばず、Cookie のない人にも 204 を返すので、鍋の存在は分からない
  .delete("/:potId/guest-session", limitReadRate, (c) => {
    const potId = c.req.param("potId");
    if (potIdPattern.test(potId)) {
      deleteCookie(c, guestCookieName(potId), { path: guestCookiePath(potId) });
    }
    return c.body(null, 204);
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
