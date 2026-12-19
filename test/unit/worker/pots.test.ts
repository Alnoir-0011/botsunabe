import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { origin, signIn } from "@test/worker/sign-in.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { digestGuestToken } from "@/worker/pot/tokens.ts";

const validSettings = { capacity: 4, rounds: 3, handSize: 3, drawnCards: "keep" };

type OpenOptions = { body?: unknown; cookie?: string; ip?: string; origin?: string };

// IP を呼び出しごとに変えるのは、回数制限（1 IP あたり 60 秒に 10 回）に、ほかのテストが巻き込まれないため
function openPot({
  body = validSettings,
  cookie = "",
  ip = crypto.randomUUID(),
  origin: requestOrigin = origin,
}: OpenOptions = {}) {
  return exports.default.fetch(`${requestOrigin}/api/pots`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: requestOrigin,
      Cookie: cookie,
      "cf-connecting-ip": ip,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function getPotView(potId: string, cookie = "", ip = crypto.randomUUID()) {
  return exports.default.fetch(`${origin}/api/pots/${potId}`, {
    headers: { Cookie: cookie, "cf-connecting-ip": ip },
  });
}

async function openAsGuest(nickname = "ゲスト太郎", settings: Record<string, unknown> = {}) {
  const response = await openPot({ body: { ...validSettings, ...settings, nickname } });
  const { potId } = await response.json<{ potId: string }>();
  const setCookie = response.headers.getSetCookie()[0] ?? "";
  return { response, potId, setCookie, cookie: setCookie.split(";")[0] ?? "" };
}

const members = (potId: string) =>
  runInDurableObject(exports.Pot.get(exports.Pot.idFromString(potId)), (_instance, state) =>
    state.storage.sql
      .exec(
        "SELECT user_id AS userId, nickname, seat, is_host AS isHost, guest_token_digest AS digest FROM member",
      )
      .toArray(),
  );

beforeEach(async () => {
  await env.DB.exec("DELETE FROM user");
});

describe("鍋を開く（設定）", () => {
  it("201 で、鍋の ID を返す", async () => {
    const response = await openPot({ body: { ...validSettings, nickname: "ゲスト太郎" } });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ potId: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });

  it.each([
    ["人数が1", { capacity: 1 }],
    ["人数が5", { capacity: 5 }],
    ["人数が小数", { capacity: 2.5 }],
    ["ラウンド数が0", { rounds: 0 }],
    ["ラウンド数が6", { rounds: 6 }],
    ["持ち込み枚数がラウンド数より少ない", { rounds: 4, handSize: 3 }],
    ["持ち込み枚数が8", { handSize: 8 }],
    ["引かれた札の扱いが知らない値", { drawnCards: "throw" }],
    ["数が文字列", { capacity: "4" }],
    ["知らない項目がある", { owner: "someone" }],
  ])("範囲外の設定（%s）では、鍋を開けない", async (_name, override) => {
    const response = await openPot({
      body: { ...validSettings, nickname: "ゲスト太郎", ...override },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Bad Request" });
  });

  it.each([
    ["人数2、ラウンド1、枚数1", { capacity: 2, rounds: 1, handSize: 1 }],
    ["人数4、ラウンド5、枚数7", { capacity: 4, rounds: 5, handSize: 7 }],
    ["枚数がラウンド数と同じ", { rounds: 5, handSize: 5 }],
    ["引かれた札を消す", { drawnCards: "remove" }],
  ])("境界の設定（%s）では、鍋を開ける", async (_name, override) => {
    const response = await openPot({
      body: { ...validSettings, nickname: "ゲスト太郎", ...override },
    });

    expect(response.status).toBe(201);
  });

  it("JSON でない本文は 400 を返す", async () => {
    const response = await openPot({ body: "not json" });

    expect(response.status).toBe(400);
  });

  it("大きすぎる本文は、読む前に 413 で断る", async () => {
    const response = await openPot({ body: { ...validSettings, nickname: "あ".repeat(3000) } });

    expect(response.status).toBe(413);
  });

  it("設定を、鍋の Durable Object に保存する", async () => {
    const { potId } = await openAsGuest();

    const pot = await runInDurableObject(
      exports.Pot.get(exports.Pot.idFromString(potId)),
      (_instance, state) =>
        state.storage.sql
          .exec(
            "SELECT capacity, rounds, hand_size AS handSize, drawn_cards AS drawnCards, status FROM pot",
          )
          .one(),
    );
    expect(pot).toEqual({
      capacity: 4,
      rounds: 3,
      handSize: 3,
      drawnCards: "keep",
      status: "waiting",
    });
  });

  it("手札置き場の札を変えない", async () => {
    const { cookie } = await signIn("github");
    const cardBody = { title: "没鍋", description: "没ネタを煮込む", reason: "時間がなかった" };
    const created = await exports.default.fetch(`${origin}/api/cards`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin, Cookie: cookie },
      body: JSON.stringify(cardBody),
    });
    expect(created.status).toBe(201);
    const before = await env.DB.prepare("SELECT * FROM card").all();
    expect(before.results).toHaveLength(1);

    await openPot({ cookie });
    await openPot({ cookie, body: { ...validSettings, drawnCards: "remove" } });

    expect(await env.DB.prepare("SELECT * FROM card").all()).toEqual(before);
  });

  it.each([
    ["別のオリジン", { Origin: "http://evil.example" }],
    ["Origin なし", {}],
  ])("フォーム形式の POST は、%s からだと CSRF として 403 で断る", async (_name, headers) => {
    // JSON の POST を断らないのは、ブラウザが別のオリジンからの JSON をプリフライトで止めるため。
    // csrf() が断るのは、プリフライトなしで送れるフォーム形式の本文
    const response = await exports.default.fetch(`${origin}/api/pots`, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain",
        "cf-connecting-ip": crypto.randomUUID(),
        ...headers,
      },
      body: JSON.stringify({ ...validSettings, nickname: "ゲスト太郎" }),
    });

    expect(response.status).toBe(403);
  });
});

describe("未ログインで開く（ゲストの奉行）", () => {
  it("ニックネームで、奉行の参加者を作る", async () => {
    const { potId } = await openAsGuest("ゲスト太郎");

    expect(await members(potId)).toEqual([
      {
        userId: null,
        nickname: "ゲスト太郎",
        seat: 0,
        isHost: 1,
        digest: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    ]);
  });

  it.each([
    ["ニックネームがない", undefined],
    ["空", ""],
    ["空白だけ", "   "],
    ["21文字", "あ".repeat(21)],
    ["改行を含む", "ゲスト\n太郎"],
  ])("ニックネームが不正（%s）なら、鍋を開けない", async (_name, nickname) => {
    const response = await openPot({ body: { ...validSettings, nickname } });

    expect(response.status).toBe(400);
  });

  it("ゲストトークンを、その鍋の経路だけに送る HttpOnly の Cookie で渡す", async () => {
    const { potId, setCookie } = await openAsGuest();

    expect(setCookie).toMatch(new RegExp(`^guest-${potId}=[\\w-]{43};`));
    expect(setCookie).toContain(`Path=/api/pots/${potId}`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).toContain("Max-Age=86400");
  });

  it("リクエストが https でも、公開するオリジン（BETTER_AUTH_URL）が http なら Secure を付けない", async () => {
    const response = await openPot({
      origin: "https://example.com",
      body: { ...validSettings, nickname: "ゲスト太郎" },
    });

    expect(response.headers.getSetCookie()[0]).not.toContain("Secure");
  });

  it("Durable Object には、ゲストトークンそのものでなくダイジェストだけを保存する", async () => {
    const { potId, cookie } = await openAsGuest();
    const token = cookie.split("=")[1] ?? "";

    const [host] = await members(potId);

    expect(host?.digest).toBe(await digestGuestToken(token));
    expect(JSON.stringify(await members(potId))).not.toContain(token);
  });

  it("鍋ごとに、別のゲストトークンを発行する", async () => {
    const first = await openAsGuest();
    const second = await openAsGuest();

    expect(first.cookie.split("=")[1]).not.toBe(second.cookie.split("=")[1]);
  });
});

describe("ログインして開く", () => {
  it("ログイン中は、表示名で奉行の参加者を作り、ゲストの Cookie を渡さない", async () => {
    const { cookie } = await signIn("github", { id: "100", name: "Taro" });

    const response = await openPot({ cookie });
    const { potId } = await response.json<{ potId: string }>();

    expect(response.status).toBe(201);
    expect(response.headers.getSetCookie()).toEqual([]);
    const user = await env.DB.prepare("SELECT id FROM user").first<{ id: string }>();
    expect(await members(potId)).toEqual([
      { userId: user?.id, nickname: "Taro", seat: 0, isHost: 1, digest: null },
    ]);
  });

  it("ログイン中にニックネームが来ても、表示名を使う", async () => {
    const { cookie } = await signIn("github", { name: "Taro" });

    const response = await openPot({ cookie, body: { ...validSettings, nickname: "偽名" } });
    const { potId } = await response.json<{ potId: string }>();

    expect((await members(potId))[0]?.nickname).toBe("Taro");
  });
});

describe("招待トークン", () => {
  it("鍋ごとに違う、推測できない長さの値で、鍋の Durable Object の名前になる", async () => {
    const first = await openAsGuest();
    const second = await openAsGuest();

    const firstView = await (await getPotView(first.potId, first.cookie)).json<{
      inviteToken: string;
    }>();
    const secondView = await (await getPotView(second.potId, second.cookie)).json<{
      inviteToken: string;
    }>();

    expect(firstView.inviteToken).toMatch(/^[\w-]{33}$/);
    expect(firstView.inviteToken).not.toBe(secondView.inviteToken);
    expect(exports.Pot.getByName(firstView.inviteToken).id.toString()).toBe(first.potId);
  });
});

describe("鍋の読み出し（奉行）", () => {
  it("ゲストの奉行は、Cookie で招待トークンと設定を読める", async () => {
    const { potId, cookie } = await openAsGuest();

    const response = await getPotView(potId, cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ...validSettings,
      role: "host",
      stage: "waiting",
      round: null,
      inviteToken: expect.stringMatching(/^[\w-]{33}$/),
      members: [{ seat: 0, nickname: "ゲスト太郎", isHost: true, isMe: true, handCount: 0 }],
    });
  });

  it("ログインユーザーの奉行は、セッションで読める", async () => {
    const { cookie } = await signIn("github");
    const { potId } = await (await openPot({ cookie })).json<{ potId: string }>();

    const response = await getPotView(potId, cookie);

    expect(response.status).toBe(200);
  });

  it("Cookie もセッションもなければ 404 を返す", async () => {
    const { potId } = await openAsGuest();

    expect((await getPotView(potId)).status).toBe(404);
  });

  it("別のユーザーのセッションでは 404 を返す", async () => {
    const taro = await signIn("github", { id: "100", email: "taro@example.com" });
    const hanako = await signIn("github", { id: "200", email: "hanako@example.com" });
    const { potId } = await (await openPot({ cookie: taro.cookie })).json<{ potId: string }>();

    expect((await getPotView(potId, hanako.cookie)).status).toBe(404);
  });

  it("別の鍋のゲストトークンでは 404 を返す", async () => {
    const first = await openAsGuest();
    const second = await openAsGuest();
    const stolen = `guest-${second.potId}=${first.cookie.split("=")[1]}`;

    expect((await getPotView(second.potId, stolen)).status).toBe(404);
  });

  it.each([
    ["形式が違う ID", "not-a-pot-id"],
    ["64桁でも、この名前空間のものでない ID", "0".repeat(64)],
    ["作られていない鍋の ID", exports.Pot.idFromName("nobody-opened-this").toString()],
  ])("%s は 404 を返す", async (_name, potId) => {
    expect((await getPotView(potId)).status).toBe(404);
  });
});

describe("鍋を開く回数の制限", () => {
  it("同じ IP から60秒に10回を超えると 429 を返す", async () => {
    const ip = crypto.randomUUID();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await openPot({ ip, body: { ...validSettings, nickname: "太郎" } })).status);
    }

    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(201));
    expect(statuses[10]).toBe(429);
  });

  it("超えたときの本文は、ほかのエラーと同じ形で返す", async () => {
    const ip = crypto.randomUUID();
    for (let i = 0; i < 10; i++) {
      await openPot({ ip });
    }

    const response = await openPot({ ip });

    expect(await response.json()).toEqual({ error: "Too Many Requests" });
  });

  it("不正な本文も、回数に数える", async () => {
    const ip = crypto.randomUUID();
    for (let i = 0; i < 10; i++) {
      await openPot({ ip, body: "not json" });
    }

    expect((await openPot({ ip })).status).toBe(429);
  });

  it("別の IP には影響しない", async () => {
    const ip = crypto.randomUUID();
    for (let i = 0; i < 11; i++) {
      await openPot({ ip });
    }

    expect((await openPot({ body: { ...validSettings, nickname: "太郎" } })).status).toBe(201);
  });
});

describe("招待トークンの応答のキャッシュ", () => {
  it("奉行向けの読み出しは、no-store を付けて返す", async () => {
    const { potId, cookie } = await openAsGuest();

    const response = await getPotView(potId, cookie);

    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("招待トークンが衝突したとき", () => {
  // 乱数を差し替えるのは、128ビットの乱数は実際には衝突せず、衝突の経路を通すにはトークンを固定するしかないため。
  // 招待トークン（16バイト）の生成だけを固定し、ゲストトークン（32バイト）などは本物の乱数のままにする
  function collideInviteTokens() {
    const original = crypto.getRandomValues.bind(crypto);
    vi.spyOn(crypto, "getRandomValues").mockImplementation(((array: ArrayBufferView) => {
      if (array instanceof Uint8Array && array.length === 16) {
        array.fill(7);
        return array;
      }
      return original(array as Uint8Array);
    }) as typeof crypto.getRandomValues);
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("他人の鍋を開き直さず、ゲストトークンも渡さずに 500 を返す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    collideInviteTokens();
    const first = await openAsGuest("先に開いた人");
    expect(first.response.status).toBe(201);

    const second = await openPot({ body: { ...validSettings, nickname: "後から開いた人" } });

    expect(second.status).toBe(500);
    expect(await second.json()).toEqual({ error: "Internal Server Error" });
    expect(second.headers.getSetCookie()).toEqual([]);
    expect((await members(first.potId)).map((member) => member.nickname)).toEqual(["先に開いた人"]);
  });
});

describe("奉行向けの読み出しの回数制限", () => {
  it("同じ IP から60秒に60回を超えると 429 を返す", async () => {
    const { potId, cookie } = await openAsGuest();
    const ip = crypto.randomUUID();
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) {
      statuses.push((await getPotView(potId, cookie, ip)).status);
    }

    expect(statuses.slice(0, 60)).toEqual(Array(60).fill(200));
    expect(statuses[60]).toBe(429);
  });

  it("鍋を開く回数とは、別に数える", async () => {
    const { potId, cookie } = await openAsGuest();
    const ip = crypto.randomUUID();
    for (let i = 0; i < 10; i++) {
      await getPotView(potId, cookie, ip);
    }

    const response = await openPot({ ip, body: { ...validSettings, nickname: "太郎" } });

    expect(response.status).toBe(201);
  });
});

describe("IPv6 の回数制限", () => {
  it("同じ /64 のアドレスを変えても、鍋を開く回数は1つにまとめて数える", async () => {
    const statuses: number[] = [];
    const prefix = `2001:db8:${crypto.getRandomValues(new Uint16Array(1))[0]?.toString(16)}:1`;
    for (let i = 0; i < 11; i++) {
      const response = await openPot({
        ip: `${prefix}:${i}:${i}:${i}:${i}`,
        body: { ...validSettings, nickname: "太郎" },
      });
      statuses.push(response.status);
    }

    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(201));
    expect(statuses[10]).toBe(429);
  });
});

type JoinOptions = { body?: unknown; cookie?: string; ip?: string };

function joinPot(potId: string, { body, cookie = "", ip = crypto.randomUUID() }: JoinOptions = {}) {
  return exports.default.fetch(`${origin}/api/pots/${potId}/members`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      Cookie: cookie,
      "cf-connecting-ip": ip,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function openPotForJoin(settings: Record<string, unknown> = {}) {
  const host = await openAsGuest("奉行太郎", settings);
  const view = await (await getPotView(host.potId, host.cookie)).json<{ inviteToken: string }>();
  return { ...host, inviteToken: view.inviteToken };
}

async function joinAsGuest(
  pot: { potId: string; inviteToken: string },
  nickname = "ゲスト花子",
  options: JoinOptions = {},
) {
  const response = await joinPot(pot.potId, {
    ...options,
    body: { inviteToken: pot.inviteToken, nickname },
  });
  const setCookie = response.headers.getSetCookie()[0] ?? "";
  return { response, setCookie, cookie: setCookie.split(";")[0] ?? "" };
}

// 開始した鍋にはラウンド1がある（鍋のビューを組み立てるときに要る）ので、状態だけでなくラウンドも足す
const setStatus = (potId: string, status: string) =>
  runInDurableObject(exports.Pot.get(exports.Pot.idFromString(potId)), (_instance, state) => {
    state.storage.sql.exec("UPDATE pot SET status = ?", status);
    if (status !== "waiting") {
      state.storage.sql.exec(
        "INSERT OR IGNORE INTO round (id, number) VALUES (?, 1)",
        crypto.randomUUID(),
      );
    }
  });

describe("鍋に参加する（ゲスト）", () => {
  it("201 で、鍋の ID を返す", async () => {
    const pot = await openPotForJoin();

    const { response } = await joinAsGuest(pot);

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ potId: pot.potId });
  });

  it("ニックネームで、奉行でない参加者を、奉行の次の席に作る", async () => {
    const pot = await openPotForJoin();

    await joinAsGuest(pot, "ゲスト花子");

    expect(await members(pot.potId)).toEqual([
      expect.objectContaining({ nickname: "奉行太郎", seat: 0, isHost: 1 }),
      {
        userId: null,
        nickname: "ゲスト花子",
        seat: 1,
        isHost: 0,
        digest: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    ]);
  });

  it("席順は、参加した順に連番になる", async () => {
    const pot = await openPotForJoin();

    await joinAsGuest(pot, "二番");
    await joinAsGuest(pot, "三番");
    await joinAsGuest(pot, "四番");

    expect((await members(pot.potId)).map((member) => member.seat)).toEqual([0, 1, 2, 3]);
  });

  it("同じニックネームでも、参加できる", async () => {
    const pot = await openPotForJoin();

    const { response } = await joinAsGuest(pot, "奉行太郎");

    expect(response.status).toBe(201);
    expect((await members(pot.potId)).map((member) => member.nickname)).toEqual([
      "奉行太郎",
      "奉行太郎",
    ]);
  });

  it("ゲストトークンを、その鍋の経路だけに送る HttpOnly の Cookie で渡し、ダイジェストだけを保存する", async () => {
    const pot = await openPotForJoin();

    const { setCookie, cookie } = await joinAsGuest(pot);

    expect(setCookie).toMatch(new RegExp(`^guest-${pot.potId}=[\\w-]{43};`));
    expect(setCookie).toContain(`Path=/api/pots/${pot.potId}`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).toContain("Max-Age=86400");
    const token = cookie.split("=")[1] ?? "";
    expect((await members(pot.potId))[1]?.digest).toBe(await digestGuestToken(token));
    expect(JSON.stringify(await members(pot.potId))).not.toContain(token);
  });

  it.each([
    ["ニックネームがない", undefined],
    ["空", ""],
    ["空白だけ", "   "],
    ["21文字", "あ".repeat(21)],
    ["改行を含む", "ゲスト\n花子"],
  ])("ニックネームが不正（%s）なら、400 で断り、参加者を作らない", async (_name, nickname) => {
    const pot = await openPotForJoin();

    const response = await joinPot(pot.potId, { body: { inviteToken: pot.inviteToken, nickname } });

    expect(response.status).toBe(400);
    expect(await members(pot.potId)).toHaveLength(1);
  });

  it.each([
    ["招待トークンがない", { nickname: "花子" }],
    ["招待トークンが文字列でない", { inviteToken: 1, nickname: "花子" }],
    ["招待トークンの形式が違う", { inviteToken: "short", nickname: "花子" }],
    ["知らない項目がある", { inviteToken: "x".repeat(33), nickname: "花子", isHost: true }],
    ["JSON でない", "not json"],
  ])("本文が不正（%s）なら 400 を返す", async (_name, body) => {
    const pot = await openPotForJoin();

    expect((await joinPot(pot.potId, { body })).status).toBe(400);
  });

  it("招待トークンが違えば、鍋の ID を知っていても、404 で断り、参加者を作らない", async () => {
    const pot = await openPotForJoin();

    const { response } = await joinAsGuest({ ...pot, inviteToken: "x".repeat(33) });

    expect(response.status).toBe(404);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await members(pot.potId)).toHaveLength(1);
  });

  it.each([
    ["形式が違う ID", "not-a-pot-id"],
    ["作られていない鍋の ID", exports.Pot.idFromName("nobody-opened-this").toString()],
  ])("%s は 404 を返す", async (_name, potId) => {
    const response = await joinPot(potId, {
      body: { inviteToken: "x".repeat(33), nickname: "花子" },
    });

    expect(response.status).toBe(404);
  });

  it("大きすぎる本文は、読む前に 413 で断る", async () => {
    const pot = await openPotForJoin();

    const response = await joinPot(pot.potId, {
      body: { inviteToken: pot.inviteToken, nickname: "あ".repeat(3000) },
    });

    expect(response.status).toBe(413);
  });
});

describe("鍋に参加する（ログイン）", () => {
  it("表示名で参加者を作り、ゲストの Cookie を渡さない", async () => {
    const pot = await openPotForJoin();
    const { cookie } = await signIn("github", { id: "100", name: "Taro" });

    const response = await joinPot(pot.potId, {
      cookie,
      body: { inviteToken: pot.inviteToken, nickname: "偽名" },
    });

    expect(response.status).toBe(201);
    expect(response.headers.getSetCookie()).toEqual([]);
    const user = await env.DB.prepare("SELECT id FROM user").first<{ id: string }>();
    expect((await members(pot.potId))[1]).toEqual({
      userId: user?.id,
      nickname: "Taro",
      seat: 1,
      isHost: 0,
      digest: null,
    });
  });

  it("ニックネームがなくても参加できる", async () => {
    const pot = await openPotForJoin();
    const { cookie } = await signIn("github");

    const response = await joinPot(pot.potId, { cookie, body: { inviteToken: pot.inviteToken } });

    expect(response.status).toBe(201);
  });

  it("ログイン中の人が、別人のゲストの Cookie を持っていても、そのゲストの参加者としては扱わず、ユーザーとして新しく参加する", async () => {
    const pot = await openPotForJoin({ capacity: 3 });
    const guest = await joinAsGuest(pot, "ゲスト花子");
    const { cookie: sessionCookie } = await signIn("github", { name: "Taro" });

    const response = await joinPot(pot.potId, {
      cookie: `${sessionCookie}; ${guest.cookie}`,
      body: { inviteToken: pot.inviteToken },
    });

    expect(response.status).toBe(201);
    expect(await members(pot.potId)).toHaveLength(3);
  });
});

describe("参加済みの人が、もう一度参加する", () => {
  it("ログインユーザーは、200 を返し、参加者を増やさない", async () => {
    const pot = await openPotForJoin();
    const { cookie } = await signIn("github");
    const body = { inviteToken: pot.inviteToken };
    await joinPot(pot.potId, { cookie, body });

    const again = await joinPot(pot.potId, { cookie, body });

    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ potId: pot.potId });
    expect(await members(pot.potId)).toHaveLength(2);
  });

  it("ゲストは、Cookie があれば、ニックネームがなくても、200 を返し、参加者を増やさない", async () => {
    const pot = await openPotForJoin();
    const guest = await joinAsGuest(pot);

    const again = await joinPot(pot.potId, {
      cookie: guest.cookie,
      body: { inviteToken: pot.inviteToken },
    });

    expect(again.status).toBe(200);
    expect(again.headers.getSetCookie()).toEqual([]);
    expect(await members(pot.potId)).toHaveLength(2);
  });

  it("奉行本人も、200 を返し、参加者を増やさない", async () => {
    const pot = await openPotForJoin();

    const again = await joinPot(pot.potId, {
      cookie: pot.cookie,
      body: { inviteToken: pot.inviteToken },
    });

    expect(again.status).toBe(200);
    expect(await members(pot.potId)).toHaveLength(1);
  });

  it("招待トークンが違っても、参加済みなら 200 を返す（本人がすでに知っている鍋の ID だけを返す）", async () => {
    const pot = await openPotForJoin();
    const guest = await joinAsGuest(pot);

    const again = await joinPot(pot.potId, {
      cookie: guest.cookie,
      body: { inviteToken: "x".repeat(33) },
    });

    expect(again.status).toBe(200);
    expect(await members(pot.potId)).toHaveLength(2);
  });

  it("満員や開始後でも、参加済みなら 200 を返す", async () => {
    const pot = await openPotForJoin({ capacity: 2 });
    const guest = await joinAsGuest(pot);
    await setStatus(pot.potId, "playing");

    const again = await joinPot(pot.potId, {
      cookie: guest.cookie,
      body: { inviteToken: pot.inviteToken },
    });

    expect(again.status).toBe(200);
  });
});

describe("定員と開始後の参加", () => {
  it("設定した人数を超える参加は、409 で断り、参加者を作らず、Cookie も渡さない", async () => {
    const pot = await openPotForJoin({ capacity: 2 });
    await joinAsGuest(pot, "二人目");

    const { response } = await joinAsGuest(pot, "三人目");

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Conflict" });
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await members(pot.potId)).toHaveLength(2);
  });

  it("同時に参加しても、設定した人数を超えない", async () => {
    const pot = await openPotForJoin({ capacity: 3 });

    const results = await Promise.all(
      Array.from({ length: 6 }, (_, index) => joinAsGuest(pot, `ゲスト${index}`)),
    );

    expect(results.map(({ response }) => response.status).sort()).toEqual([
      201, 201, 409, 409, 409, 409,
    ]);
    expect((await members(pot.potId)).map((member) => member.seat).sort()).toEqual([0, 1, 2]);
  });

  it("ログインしたユーザーも、満員なら 409 で断る", async () => {
    const pot = await openPotForJoin({ capacity: 2 });
    await joinAsGuest(pot, "二人目");
    const { cookie } = await signIn("github");

    const response = await joinPot(pot.potId, { cookie, body: { inviteToken: pot.inviteToken } });

    expect(response.status).toBe(409);
    expect(await members(pot.potId)).toHaveLength(2);
  });

  it.each(["playing", "finished"])("鍋が %s のときは、409 で断る", async (status) => {
    const pot = await openPotForJoin();
    await setStatus(pot.potId, status);

    const { response } = await joinAsGuest(pot);

    expect(response.status).toBe(409);
    expect(await members(pot.potId)).toHaveLength(1);
  });
});

describe("鍋の読み出し（参加者）", () => {
  it("ログイン中の人が、同じ端末のゲストの Cookie も持っているときは、ユーザー ID の参加者を返す", async () => {
    const pot = await openPotForJoin();
    const guest = await joinAsGuest(pot, "ゲスト花子");
    const { cookie: sessionCookie } = await signIn("github", { name: "Taro" });
    await joinPot(pot.potId, {
      cookie: sessionCookie,
      body: { inviteToken: pot.inviteToken },
    });

    const response = await getPotView(pot.potId, `${sessionCookie}; ${guest.cookie}`);

    expect(await response.json()).toEqual(
      expect.objectContaining({
        members: [
          expect.objectContaining({ nickname: "奉行太郎", isMe: false }),
          expect.objectContaining({ nickname: "ゲスト花子", isMe: false }),
          expect.objectContaining({ nickname: "Taro", isMe: true }),
        ],
      }),
    );
  });

  it("ログイン中でも参加者でない人は、同じ端末の別人のゲストの Cookie があっても、404 で断る", async () => {
    const pot = await openPotForJoin();
    const guest = await joinAsGuest(pot, "ゲスト花子");
    const { cookie: sessionCookie } = await signIn("github", { name: "Taro" });

    const response = await getPotView(pot.potId, `${sessionCookie}; ${guest.cookie}`);

    expect(response.status).toBe(404);
  });

  it("奉行以外の参加者には、設定の一部と、席順の参加者の一覧だけを返す", async () => {
    const pot = await openPotForJoin({ capacity: 3 });
    await joinAsGuest(pot, "ゲスト花子");
    const guest = await joinAsGuest(pot, "ゲスト次郎");

    const response = await getPotView(pot.potId, guest.cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      role: "member",
      capacity: 3,
      rounds: 3,
      handSize: 3,
      stage: "waiting",
      round: null,
      members: [
        { seat: 0, nickname: "奉行太郎", isHost: true, isMe: false, handCount: 0 },
        { seat: 1, nickname: "ゲスト花子", isHost: false, isMe: false, handCount: 0 },
        { seat: 2, nickname: "ゲスト次郎", isHost: false, isMe: true, handCount: 0 },
      ],
    });
  });

  it("参加者には、招待トークンも、ユーザー ID も、ダイジェストも返さない", async () => {
    const pot = await openPotForJoin();
    const guest = await joinAsGuest(pot, "ゲスト花子");

    const body = await (await getPotView(pot.potId, guest.cookie)).text();

    expect(body).not.toContain(pot.inviteToken);
    expect(body).not.toContain("userId");
    expect(body).not.toContain("digest");
    expect(body).not.toContain(guest.cookie.split("=")[1] ?? "");
  });

  it("参加していない人には 404 を返す", async () => {
    const pot = await openPotForJoin();
    await joinAsGuest(pot);

    expect((await getPotView(pot.potId)).status).toBe(404);
  });

  it("別の鍋の参加者のゲストトークンでは 404 を返す", async () => {
    const first = await openPotForJoin();
    const second = await openPotForJoin();
    const guest = await joinAsGuest(first);
    const stolen = `guest-${second.potId}=${guest.cookie.split("=")[1]}`;

    expect((await getPotView(second.potId, stolen)).status).toBe(404);
  });
});

describe("参加の経路", () => {
  it("POST 以外のメソッドは、405 と Allow で断る", async () => {
    const pot = await openPotForJoin();

    const response = await exports.default.fetch(`${origin}/api/pots/${pot.potId}/members`, {
      method: "GET",
      headers: { "cf-connecting-ip": crypto.randomUUID() },
    });

    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("POST");
  });
});

describe("参加の回数制限", () => {
  it("同じ IP から60秒に10回を超えると 429 を返す", async () => {
    const pot = await openPotForJoin({ capacity: 4 });
    const ip = crypto.randomUUID();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await joinAsGuest(pot, "ゲスト", { ip })).response.status);
    }

    expect(statuses.slice(0, 3)).toEqual([201, 201, 201]);
    expect(statuses.slice(3, 10)).toEqual(Array(7).fill(409));
    expect(statuses[10]).toBe(429);
  });

  it("不正な本文も、回数に数える", async () => {
    const pot = await openPotForJoin();
    const ip = crypto.randomUUID();
    for (let i = 0; i < 10; i++) {
      await joinPot(pot.potId, { ip, body: "not json" });
    }

    expect((await joinAsGuest(pot, "ゲスト", { ip })).response.status).toBe(429);
  });

  it("鍋を開く回数や読み出しの回数とは、別に数える", async () => {
    const pot = await openPotForJoin();
    const ip = crypto.randomUUID();
    for (let i = 0; i < 10; i++) {
      await getPotView(pot.potId, pot.cookie, ip);
      await openPot({ ip });
    }

    expect((await joinAsGuest(pot, "ゲスト", { ip })).response.status).toBe(201);
  });

  it("超えたときの本文は、ほかのエラーと同じ形で返す", async () => {
    const pot = await openPotForJoin();
    const ip = crypto.randomUUID();
    for (let i = 0; i < 10; i++) {
      await joinPot(pot.potId, { ip, body: "not json" });
    }

    const { response } = await joinAsGuest(pot, "ゲスト", { ip });

    expect(await response.json()).toEqual({ error: "Too Many Requests" });
  });
});
