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

function getHostView(potId: string, cookie = "", ip = crypto.randomUUID()) {
  return exports.default.fetch(`${origin}/api/pots/${potId}`, {
    headers: { Cookie: cookie, "cf-connecting-ip": ip },
  });
}

async function openAsGuest(nickname = "ゲスト太郎") {
  const response = await openPot({ body: { ...validSettings, nickname } });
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

  it("https では Secure を付ける", async () => {
    const response = await openPot({
      origin: "https://example.com",
      body: { ...validSettings, nickname: "ゲスト太郎" },
    });

    expect(response.headers.getSetCookie()[0]).toContain("Secure");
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

    const firstView = await (await getHostView(first.potId, first.cookie)).json<{
      inviteToken: string;
    }>();
    const secondView = await (await getHostView(second.potId, second.cookie)).json<{
      inviteToken: string;
    }>();

    expect(firstView.inviteToken).toMatch(/^[\w-]{22}$/);
    expect(firstView.inviteToken).not.toBe(secondView.inviteToken);
    expect(exports.Pot.getByName(firstView.inviteToken).id.toString()).toBe(first.potId);
  });
});

describe("奉行向けの鍋の読み出し", () => {
  it("ゲストの奉行は、Cookie で招待トークンと設定を読める", async () => {
    const { potId, cookie } = await openAsGuest();

    const response = await getHostView(potId, cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ...validSettings,
      inviteToken: expect.stringMatching(/^[\w-]{22}$/),
    });
  });

  it("ログインユーザーの奉行は、セッションで読める", async () => {
    const { cookie } = await signIn("github");
    const { potId } = await (await openPot({ cookie })).json<{ potId: string }>();

    const response = await getHostView(potId, cookie);

    expect(response.status).toBe(200);
  });

  it("Cookie もセッションもなければ 404 を返す", async () => {
    const { potId } = await openAsGuest();

    expect((await getHostView(potId)).status).toBe(404);
  });

  it("別のユーザーのセッションでは 404 を返す", async () => {
    const taro = await signIn("github", { id: "100", email: "taro@example.com" });
    const hanako = await signIn("github", { id: "200", email: "hanako@example.com" });
    const { potId } = await (await openPot({ cookie: taro.cookie })).json<{ potId: string }>();

    expect((await getHostView(potId, hanako.cookie)).status).toBe(404);
  });

  it("別の鍋のゲストトークンでは 404 を返す", async () => {
    const first = await openAsGuest();
    const second = await openAsGuest();
    const stolen = `guest-${second.potId}=${first.cookie.split("=")[1]}`;

    expect((await getHostView(second.potId, stolen)).status).toBe(404);
  });

  it.each([
    ["形式が違う ID", "not-a-pot-id"],
    ["64桁でも、この名前空間のものでない ID", "0".repeat(64)],
    ["作られていない鍋の ID", exports.Pot.idFromName("nobody-opened-this").toString()],
  ])("%s は 404 を返す", async (_name, potId) => {
    expect((await getHostView(potId)).status).toBe(404);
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

    const response = await getHostView(potId, cookie);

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
      statuses.push((await getHostView(potId, cookie, ip)).status);
    }

    expect(statuses.slice(0, 60)).toEqual(Array(60).fill(200));
    expect(statuses[60]).toBe(429);
  });

  it("鍋を開く回数とは、別に数える", async () => {
    const { potId, cookie } = await openAsGuest();
    const ip = crypto.randomUUID();
    for (let i = 0; i < 10; i++) {
      await getHostView(potId, cookie, ip);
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
