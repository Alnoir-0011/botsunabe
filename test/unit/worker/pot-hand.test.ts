import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { origin, signIn } from "@test/worker/sign-in.ts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const settings = { capacity: 4, rounds: 2, handSize: 3, drawnCards: "keep" };

type HandCard = {
  id: string;
  sourceCardId: string | null;
  title: string;
  description: string;
  reason: string;
};

type RequestOptions = { method?: string; body?: unknown; cookie?: string; ip?: string };

// IP を呼び出しごとに変えるのは、回数制限（1 IP あたり 60 秒に 100 回）に、ほかのテストが巻き込まれないため
function request(path: string, { method = "GET", body, cookie = "", ip }: RequestOptions = {}) {
  return exports.default.fetch(`${origin}${path}`, {
    method,
    headers: {
      Origin: origin,
      Cookie: cookie,
      "cf-connecting-ip": ip ?? crypto.randomUUID(),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const cookieOf = (response: Response) =>
  (response.headers.getSetCookie()[0] ?? "").split(";")[0] ?? "";

const card = (title: string) => ({
  title,
  description: `${title}の説明`,
  reason: `${title}の理由`,
});

async function openPot(options: { cookie?: string; nickname?: string } = {}) {
  const response = await request("/api/pots", {
    method: "POST",
    cookie: options.cookie,
    body: { ...settings, nickname: options.nickname ?? "奉行太郎" },
  });
  const { potId } = await response.json<{ potId: string }>();
  const cookie = options.cookie ?? cookieOf(response);
  const view = await (await request(`/api/pots/${potId}`, { cookie })).json<{
    inviteToken: string;
  }>();
  return { potId, cookie, inviteToken: view.inviteToken };
}

type Pot = Awaited<ReturnType<typeof openPot>>;

async function joinAsGuest(pot: Pot, nickname: string) {
  const response = await request(`/api/pots/${pot.potId}/members`, {
    method: "POST",
    body: { inviteToken: pot.inviteToken, nickname },
  });
  return { cookie: cookieOf(response) };
}

async function createStashCard(cookie: string, title: string) {
  const response = await request("/api/cards", { method: "POST", cookie, body: card(title) });
  return (await response.json<{ card: { id: string } }>()).card.id;
}

const bring = (pot: Pot, cookie: string, body: unknown) =>
  request(`/api/pots/${pot.potId}/hand`, { method: "POST", cookie, body });

const broughtId = async (pot: Pot, cookie: string, body: unknown) =>
  (await (await bring(pot, cookie, body)).json<{ hand: HandCard[] }>()).hand[0]?.id;

const getHand = async (pot: Pot, cookie: string) =>
  (await (await request(`/api/pots/${pot.potId}/hand`, { cookie })).json<{ hand: HandCard[] }>())
    .hand;

const handRows = (potId: string) =>
  runInDurableObject(exports.Pot.get(exports.Pot.idFromString(potId)), (_instance, state) =>
    state.storage.sql.exec("SELECT title FROM hand").toArray(),
  );

const startPot = (potId: string) =>
  runInDurableObject(exports.Pot.get(exports.Pot.idFromString(potId)), (_instance, state) => {
    state.storage.sql.exec("UPDATE pot SET status = 'playing'");
  });

const handCounts = async (pot: Pot, cookie: string) =>
  (
    await (
      await request(`/api/pots/${pot.potId}`, { cookie })
    ).json<{
      members: { nickname: string; handCount: number }[];
    }>()
  ).members.map((member) => [member.nickname, member.handCount]);

beforeEach(async () => {
  await env.DB.exec("DELETE FROM user");
});

describe("ゲストが札を作って持ち込む", () => {
  it("作った札が手札に入り、持ち込んだ順に、持ち主にだけ返る", async () => {
    const pot = await openPot();

    const response = await bring(pot, pot.cookie, { cards: [card("一枚目"), card("二枚目")] });

    expect(response.status).toBe(201);
    expect((await response.json<{ hand: HandCard[] }>()).hand).toEqual([
      { id: expect.any(String), sourceCardId: null, ...card("一枚目") },
      { id: expect.any(String), sourceCardId: null, ...card("二枚目") },
    ]);
    expect((await getHand(pot, pot.cookie)).map((entry) => entry.title)).toEqual([
      "一枚目",
      "二枚目",
    ]);
  });

  it("札の入力ルールに合わない札があれば、400 で、1枚も入らない", async () => {
    const pot = await openPot();

    const response = await bring(pot, pot.cookie, {
      cards: [card("正しい札"), { ...card("空の理由"), reason: "  " }],
    });

    expect(response.status).toBe(400);
    expect(await handRows(pot.potId)).toEqual([]);
  });

  it("本文の項目が知らない形なら、400", async () => {
    const pot = await openPot();

    expect((await bring(pot, pot.cookie, { cards: [{ ...card("札"), extra: 1 }] })).status).toBe(
      400,
    );
    expect((await bring(pot, pot.cookie, { cards: [] })).status).toBe(400);
    expect((await bring(pot, pot.cookie, {})).status).toBe(400);
  });

  it("手札置き場の札の ID は、受け付けない", async () => {
    const pot = await openPot();

    const response = await bring(pot, pot.cookie, { cardIds: [crypto.randomUUID()] });

    expect(response.status).toBe(400);
  });

  it("持ち込み枚数を超える持ち込みは、409 で、一部も入らない", async () => {
    const pot = await openPot();
    await bring(pot, pot.cookie, { cards: [card("一枚目"), card("二枚目")] });

    const response = await bring(pot, pot.cookie, { cards: [card("三枚目"), card("四枚目")] });

    expect(response.status).toBe(409);
    expect(await handRows(pot.potId)).toHaveLength(2);
  });

  it("持ち込み枚数ちょうどまでは入る", async () => {
    const pot = await openPot();
    await bring(pot, pot.cookie, { cards: [card("一枚目"), card("二枚目")] });

    const response = await bring(pot, pot.cookie, { cards: [card("三枚目")] });

    expect(response.status).toBe(201);
    expect(await handRows(pot.potId)).toHaveLength(3);
  });

  it("開始後は、409 で持ち込めない", async () => {
    const pot = await openPot();
    await startPot(pot.potId);

    const response = await bring(pot, pot.cookie, { cards: [card("遅れた札")] });

    expect(response.status).toBe(409);
    expect(await handRows(pot.potId)).toEqual([]);
  });

  it("参加していない人は、404 で持ち込めない", async () => {
    const pot = await openPot();

    const response = await bring(pot, "", { cards: [card("部外者の札")] });

    expect(response.status).toBe(404);
    expect(await handRows(pot.potId)).toEqual([]);
  });

  it("別の鍋のゲストの Cookie では、持ち込めない", async () => {
    const pot = await openPot();
    const other = await openPot({ nickname: "別の奉行" });

    const response = await bring(pot, other.cookie, { cards: [card("別の鍋の札")] });

    expect(response.status).toBe(404);
  });

  it("本文が32KB を超えると、読む前に 413", async () => {
    const pot = await openPot();

    const response = await bring(pot, pot.cookie, {
      cards: [{ ...card("札"), reason: "あ".repeat(40_000) }],
    });

    expect(response.status).toBe(413);
  });
});

describe("ログインユーザーが手札置き場の札を持ち込む", () => {
  it("手札置き場の札の中身が写され、元の札の ID が残る", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });
    const cardId = await createStashCard(cookie, "没ネタ");

    const response = await bring(pot, cookie, { cardIds: [cardId] });

    expect(response.status).toBe(201);
    expect(await getHand(pot, cookie)).toEqual([
      { id: expect.any(String), sourceCardId: cardId, ...card("没ネタ") },
    ]);
  });

  it("持ち込んだあとに元の札を変えたり消したりしても、手札は持ち込んだ時点の中身のまま", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });
    const cardId = await createStashCard(cookie, "没ネタ");
    await bring(pot, cookie, { cardIds: [cardId] });

    await request(`/api/cards/${cardId}`, { method: "PUT", cookie, body: card("書き換えた") });
    await request(`/api/cards/${cardId}`, { method: "DELETE", cookie });

    expect((await getHand(pot, cookie)).map((entry) => entry.title)).toEqual(["没ネタ"]);
  });

  it("他人の札は、404 で持ち込めず、同時に選んだ自分の札も入らない", async () => {
    const taro = (await signIn("github", { id: "100", email: "taro@example.com" })).cookie;
    const hanako = (await signIn("github", { id: "200", email: "hanako@example.com" })).cookie;
    const pot = await openPot({ cookie: taro });
    const own = await createStashCard(taro, "自分の札");
    const others = await createStashCard(hanako, "他人の札");

    const response = await bring(pot, taro, { cardIds: [own, others] });

    expect(response.status).toBe(404);
    expect(await handRows(pot.potId)).toEqual([]);
  });

  it("存在しない札は、他人の札と同じ 404", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });

    const response = await bring(pot, cookie, { cardIds: [crypto.randomUUID()] });

    expect(response.status).toBe(404);
  });

  it("持ち込み済みの札をもう一度送っても、増えず、エラーにもならない", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });
    const first = await createStashCard(cookie, "一枚目");
    const second = await createStashCard(cookie, "二枚目");
    await bring(pot, cookie, { cardIds: [first] });

    const response = await bring(pot, cookie, { cardIds: [first, second] });

    expect(response.status).toBe(201);
    expect((await getHand(pot, cookie)).map((entry) => entry.title)).toEqual(["一枚目", "二枚目"]);
  });

  it("持ち込み済みを除いた枚数で、持ち込み枚数を数える", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });
    const ids = [
      await createStashCard(cookie, "一"),
      await createStashCard(cookie, "二"),
      await createStashCard(cookie, "三"),
    ];
    await bring(pot, cookie, { cardIds: ids });

    const again = await bring(pot, cookie, { cardIds: ids });

    expect(again.status).toBe(201);
    expect(await handRows(pot.potId)).toHaveLength(3);
  });

  it("同じ札を1回の送信で2回選ぶと、400", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });
    const cardId = await createStashCard(cookie, "没ネタ");

    const response = await bring(pot, cookie, { cardIds: [cardId, cardId] });

    expect(response.status).toBe(400);
  });

  it("持ち込み枚数を超える持ち込みは、409 で、一部も入らない", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });
    const ids = await Promise.all(["一", "二", "三", "四"].map((t) => createStashCard(cookie, t)));

    const response = await bring(pot, cookie, { cardIds: ids });

    expect(response.status).toBe(409);
    expect(await handRows(pot.potId)).toEqual([]);
  });

  it("作った札の中身は送れない。先に手札置き場へ保存する", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });

    const response = await bring(pot, cookie, { cards: [card("保存されない札")] });

    expect(response.status).toBe(400);
    expect(await handRows(pot.potId)).toEqual([]);
  });

  it("参加していないユーザーは、自分の札でも、404 で持ち込めない", async () => {
    const taro = (await signIn("github", { id: "100", email: "taro@example.com" })).cookie;
    const hanako = (await signIn("github", { id: "200", email: "hanako@example.com" })).cookie;
    const pot = await openPot({ cookie: taro });
    const cardId = await createStashCard(hanako, "花子の札");

    const response = await bring(pot, hanako, { cardIds: [cardId] });

    expect(response.status).toBe(404);
  });

  it("ログイン中は、同じ端末に残った別人のゲストの Cookie で持ち込まない", async () => {
    const pot = await openPot();
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const cardId = await createStashCard(cookie, "没ネタ");

    const response = await bring(pot, `${cookie}; ${pot.cookie}`, { cardIds: [cardId] });

    expect(response.status).toBe(404);
    expect(await handRows(pot.potId)).toEqual([]);
  });
});

describe("同時の持ち込みと再送", () => {
  it("同時に送っても、持ち込み枚数を超えない", async () => {
    const pot = await openPot();

    const responses = await Promise.all(
      [1, 2, 3].map((n) => bring(pot, pot.cookie, { cards: [card(`札${n}a`), card(`札${n}b`)] })),
    );

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409, 409]);
    expect(await handRows(pot.potId)).toHaveLength(2);
  });

  it("持ち込み済みの札だけを再送しても、全員への配信は起きない", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });
    const cardId = await createStashCard(cookie, "没ネタ");
    await bring(pot, cookie, { cardIds: [cardId] });
    const user = await env.DB.prepare("SELECT id FROM user").first<{ id: string }>();

    const broadcasts = await runInDurableObject(
      exports.Pot.get(exports.Pot.idFromString(pot.potId)),
      async (instance) => {
        const spy = vi.spyOn(instance, "broadcast");
        await instance.addHand({ userId: user?.id }, [{ sourceCardId: cardId, ...card("没ネタ") }]);
        return spy.mock.calls.length;
      },
    );

    expect(broadcasts).toBe(0);
  });
});

describe("ログイン中のゲストの Cookie", () => {
  it("ログイン中は、同じ端末に残った別人のゲストの Cookie では、取得も編集も取り消しもできない", async () => {
    const pot = await openPot();
    const handId = await broughtId(pot, pot.cookie, { cards: [card("ゲストの札")] });
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const both = `${cookie}; ${pot.cookie}`;

    expect((await request(`/api/pots/${pot.potId}/hand`, { cookie: both })).status).toBe(404);
    expect(
      (
        await request(`/api/pots/${pot.potId}/hand/${handId}`, {
          method: "PUT",
          cookie: both,
          body: card("書き換え"),
        })
      ).status,
    ).toBe(404);
    expect(
      (await request(`/api/pots/${pot.potId}/hand/${handId}`, { method: "DELETE", cookie: both }))
        .status,
    ).toBe(404);
    expect((await getHand(pot, pot.cookie)).map((entry) => entry.title)).toEqual(["ゲストの札"]);
  });
});

describe("手札を取得する", () => {
  it("自分の手札だけが返り、他の参加者の手札は含まれない", async () => {
    const pot = await openPot();
    const guest = await joinAsGuest(pot, "ゲスト花子");
    await bring(pot, pot.cookie, { cards: [card("奉行の札")] });
    await bring(pot, guest.cookie, { cards: [card("花子の札")] });

    expect((await getHand(pot, pot.cookie)).map((entry) => entry.title)).toEqual(["奉行の札"]);
    expect((await getHand(pot, guest.cookie)).map((entry) => entry.title)).toEqual(["花子の札"]);
  });

  it("参加していない人は、404", async () => {
    const pot = await openPot();

    expect((await request(`/api/pots/${pot.potId}/hand`)).status).toBe(404);
  });

  it("形式の違う鍋の ID は、404", async () => {
    expect((await request("/api/pots/not-a-pot-id/hand")).status).toBe(404);
  });

  it("鍋のビューには、手札の枚数だけが載り、中身は載らない", async () => {
    const pot = await openPot();
    const guest = await joinAsGuest(pot, "ゲスト花子");
    await bring(pot, pot.cookie, { cards: [card("奉行の秘密札")] });

    const text = await (await request(`/api/pots/${pot.potId}`, { cookie: guest.cookie })).text();

    expect(await handCounts(pot, guest.cookie)).toEqual([
      ["奉行太郎", 1],
      ["ゲスト花子", 0],
    ]);
    expect(text).not.toContain("秘密札");
    expect(text).not.toContain("の説明");
    expect(text).not.toContain("の理由");
  });
});

describe("手札を編集する", () => {
  const edit = (pot: Pot, cookie: string, handId: string | undefined, body: unknown) =>
    request(`/api/pots/${pot.potId}/hand/${handId}`, { method: "PUT", cookie, body });

  const stashRow = (id: string) =>
    env.DB.prepare("SELECT title, description, reason FROM card WHERE id = ?")
      .bind(id)
      .first<{ title: string; description: string; reason: string }>();

  it("ゲストは、待合の間、自分の手札を編集でき、並びは変わらない", async () => {
    const pot = await openPot();
    const handId = await broughtId(pot, pot.cookie, { cards: [card("直す前"), card("そのまま")] });

    const response = await edit(pot, pot.cookie, handId, card("直した後"));

    expect(response.status).toBe(200);
    expect((await response.json<{ hand: HandCard[] }>()).hand.map((entry) => entry.title)).toEqual([
      "直した後",
      "そのまま",
    ]);
    expect(await getHand(pot, pot.cookie)).toEqual([
      { id: handId, sourceCardId: null, ...card("直した後") },
      expect.objectContaining({ title: "そのまま" }),
    ]);
  });

  it("入力ルールに合わない札は、400 で、手札を変えない", async () => {
    const pot = await openPot();
    const handId = await broughtId(pot, pot.cookie, { cards: [card("直す前")] });

    const response = await edit(pot, pot.cookie, handId, { ...card("直す前"), reason: " " });

    expect(response.status).toBe(400);
    expect((await getHand(pot, pot.cookie)).map((entry) => entry.title)).toEqual(["直す前"]);
  });

  it("知らない項目がある本文は、400", async () => {
    const pot = await openPot();
    const handId = await broughtId(pot, pot.cookie, { cards: [card("直す前")] });

    expect((await edit(pot, pot.cookie, handId, { ...card("直す前"), id: "x" })).status).toBe(400);
  });

  it("ログインユーザーが編集すると、手札と手札置き場の元の札の両方が変わる", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });
    const cardId = await createStashCard(cookie, "直す前");
    const handId = await broughtId(pot, cookie, { cardIds: [cardId] });

    const response = await edit(pot, cookie, handId, card("直した後"));

    expect(response.status).toBe(200);
    expect((await getHand(pot, cookie)).map((entry) => entry.title)).toEqual(["直した後"]);
    expect(await stashRow(cardId)).toEqual(card("直した後"));
  });

  it("編集していない項目は、手札置き場で持ち込んだあとに直した値を、手札の古い値で戻さない", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });
    const cardId = await createStashCard(cookie, "持ち込んだ時の題");
    const handId = await broughtId(pot, cookie, { cardIds: [cardId] });
    await request(`/api/cards/${cardId}`, {
      method: "PUT",
      cookie,
      body: { ...card("持ち込んだ時の題"), title: "手札置き場で直した題" },
    });

    await edit(pot, cookie, handId, {
      ...card("持ち込んだ時の題"),
      description: "待合で直した説明",
    });

    expect(await stashRow(cardId)).toEqual({
      title: "手札置き場で直した題",
      description: "待合で直した説明",
      reason: card("持ち込んだ時の題").reason,
    });
    expect((await getHand(pot, cookie)).map((entry) => entry.title)).toEqual(["持ち込んだ時の題"]);
  });

  it("元の札を手札置き場から消していても、手札だけを更新し、札を作り直さない", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });
    const cardId = await createStashCard(cookie, "直す前");
    const handId = await broughtId(pot, cookie, { cardIds: [cardId] });
    await request(`/api/cards/${cardId}`, { method: "DELETE", cookie });

    const response = await edit(pot, cookie, handId, card("直した後"));

    expect(response.status).toBe(200);
    expect((await getHand(pot, cookie)).map((entry) => entry.title)).toEqual(["直した後"]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS count FROM card").first()).toEqual({
      count: 0,
    });
  });

  it("手札の元の札の ID が他人の札を指していても、他人の札は変えない", async () => {
    const taro = (await signIn("github", { id: "100", email: "taro@example.com" })).cookie;
    const hanako = (await signIn("github", { id: "200", email: "hanako@example.com" })).cookie;
    const pot = await openPot({ cookie: taro });
    const others = await createStashCard(hanako, "花子の札");
    const handId = await broughtId(pot, taro, {
      cardIds: [await createStashCard(taro, "太郎の札")],
    });
    await runInDurableObject(exports.Pot.get(exports.Pot.idFromString(pot.potId)), (_i, state) => {
      state.storage.sql.exec("UPDATE hand SET source_card_id = ?", others);
    });

    const response = await edit(pot, taro, handId, card("書き換え"));

    expect(response.status).toBe(200);
    expect((await stashRow(others))?.title).toBe("花子の札");
  });

  it("他の参加者の手札は、404 で編集できない", async () => {
    const pot = await openPot();
    const guest = await joinAsGuest(pot, "ゲスト花子");
    const handId = await broughtId(pot, pot.cookie, { cards: [card("奉行の札")] });

    const response = await edit(pot, guest.cookie, handId, card("書き換え"));

    expect(response.status).toBe(404);
    expect((await getHand(pot, pot.cookie)).map((entry) => entry.title)).toEqual(["奉行の札"]);
  });

  it("開始後は、409 で編集できず、手札置き場の元の札も変えない", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });
    const cardId = await createStashCard(cookie, "直す前");
    const handId = await broughtId(pot, cookie, { cardIds: [cardId] });
    await startPot(pot.potId);

    const response = await edit(pot, cookie, handId, card("直した後"));

    expect(response.status).toBe(409);
    expect((await getHand(pot, cookie)).map((entry) => entry.title)).toEqual(["直す前"]);
    expect((await stashRow(cardId))?.title).toBe("直す前");
  });

  it("参加していない人と、形式の違う手札の ID と、ない手札は、404", async () => {
    const pot = await openPot();
    const handId = await broughtId(pot, pot.cookie, { cards: [card("奉行の札")] });

    expect((await edit(pot, "", handId, card("書き換え"))).status).toBe(404);
    expect((await edit(pot, pot.cookie, "x", card("書き換え"))).status).toBe(404);
    expect((await edit(pot, pot.cookie, crypto.randomUUID(), card("書き換え"))).status).toBe(404);
  });

  it("本文が8KB を超えると、読む前に 413", async () => {
    const pot = await openPot();
    const handId = await broughtId(pot, pot.cookie, { cards: [card("奉行の札")] });

    const response = await edit(pot, pot.cookie, handId, {
      ...card("札"),
      reason: "あ".repeat(9000),
    });

    expect(response.status).toBe(413);
  });

  it("編集も、持ち込みと同じ枠（60秒に100回）で数える", async () => {
    const pot = await openPot();
    const handId = await broughtId(pot, pot.cookie, { cards: [card("奉行の札")] });
    const ip = crypto.randomUUID();
    const statuses: number[] = [];

    for (let i = 0; i < 101; i++) {
      const response = await request(`/api/pots/${pot.potId}/hand/${handId}`, {
        method: "PUT",
        cookie: pot.cookie,
        body: card(`札${i}`),
        ip,
      });
      statuses.push(response.status);
    }

    expect(statuses.slice(0, 100).every((status) => status === 200)).toBe(true);
    expect(statuses[100]).toBe(429);
  });
});

describe("手札を外す", () => {
  it("待合の間は、自分の手札を外せる", async () => {
    const pot = await openPot();
    const [first] = (
      await (
        await bring(pot, pot.cookie, { cards: [card("一枚目"), card("二枚目")] })
      ).json<{ hand: HandCard[] }>()
    ).hand;

    const response = await request(`/api/pots/${pot.potId}/hand/${first?.id}`, {
      method: "DELETE",
      cookie: pot.cookie,
    });

    expect(response.status).toBe(204);
    expect((await getHand(pot, pot.cookie)).map((entry) => entry.title)).toEqual(["二枚目"]);
  });

  it("外すと、同じ札をもう一度持ち込める", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const pot = await openPot({ cookie });
    const cardId = await createStashCard(cookie, "没ネタ");
    const [brought] = (
      await (await bring(pot, cookie, { cardIds: [cardId] })).json<{ hand: HandCard[] }>()
    ).hand;
    await request(`/api/pots/${pot.potId}/hand/${brought?.id}`, { method: "DELETE", cookie });

    const response = await bring(pot, cookie, { cardIds: [cardId] });

    expect(response.status).toBe(201);
    expect(await handRows(pot.potId)).toHaveLength(1);
  });

  it("他の参加者の手札は、404 で外せない", async () => {
    const pot = await openPot();
    const guest = await joinAsGuest(pot, "ゲスト花子");
    const [hostCard] = (
      await (
        await bring(pot, pot.cookie, { cards: [card("奉行の札")] })
      ).json<{ hand: HandCard[] }>()
    ).hand;

    const response = await request(`/api/pots/${pot.potId}/hand/${hostCard?.id}`, {
      method: "DELETE",
      cookie: guest.cookie,
    });

    expect(response.status).toBe(404);
    expect(await handRows(pot.potId)).toHaveLength(1);
  });

  it("開始後は、409 で外せない", async () => {
    const pot = await openPot();
    const [first] = (
      await (await bring(pot, pot.cookie, { cards: [card("一枚目")] })).json<{ hand: HandCard[] }>()
    ).hand;
    await startPot(pot.potId);

    const response = await request(`/api/pots/${pot.potId}/hand/${first?.id}`, {
      method: "DELETE",
      cookie: pot.cookie,
    });

    expect(response.status).toBe(409);
    expect(await handRows(pot.potId)).toHaveLength(1);
  });

  it("参加していない人と、形式の違う手札の ID は、404", async () => {
    const pot = await openPot();

    expect(
      (await request(`/api/pots/${pot.potId}/hand/${crypto.randomUUID()}`, { method: "DELETE" }))
        .status,
    ).toBe(404);
    expect(
      (await request(`/api/pots/${pot.potId}/hand/x`, { method: "DELETE", cookie: pot.cookie }))
        .status,
    ).toBe(404);
  });
});

describe("参加者への反映", () => {
  it("持ち込むと、鍋のビューの手札の枚数が増え、外すと減る", async () => {
    const pot = await openPot();
    const guest = await joinAsGuest(pot, "ゲスト花子");

    const brought = await bring(pot, guest.cookie, { cards: [card("一枚目"), card("二枚目")] });
    const countsAfterBring = await handCounts(pot, pot.cookie);
    const [first] = (await brought.json<{ hand: HandCard[] }>()).hand;
    await request(`/api/pots/${pot.potId}/hand/${first?.id}`, {
      method: "DELETE",
      cookie: guest.cookie,
    });

    expect(countsAfterBring).toEqual([
      ["奉行太郎", 0],
      ["ゲスト花子", 2],
    ]);
    expect(await handCounts(pot, pot.cookie)).toEqual([
      ["奉行太郎", 0],
      ["ゲスト花子", 1],
    ]);
  });
});

describe("回数制限", () => {
  it("同じ IP から60秒に100回を超えると、持ち込みは 429", async () => {
    const pot = await openPot();
    const ip = crypto.randomUUID();
    const statuses: number[] = [];

    for (let i = 0; i < 101; i++) {
      const response = await request(`/api/pots/${pot.potId}/hand`, {
        method: "POST",
        cookie: pot.cookie,
        body: { cards: [card("札")] },
        ip,
      });
      statuses.push(response.status);
    }

    expect(statuses[99]).not.toBe(429);
    expect(statuses[100]).toBe(429);
  });

  it("外す操作も、同じ枠で数える", async () => {
    const pot = await openPot();
    const ip = crypto.randomUUID();
    const statuses: number[] = [];

    for (let i = 0; i < 101; i++) {
      const response = await request(`/api/pots/${pot.potId}/hand/${crypto.randomUUID()}`, {
        method: "DELETE",
        cookie: pot.cookie,
        ip,
      });
      statuses.push(response.status);
    }

    expect(statuses.slice(0, 100).every((status) => status === 404)).toBe(true);
    expect(statuses[100]).toBe(429);
  });

  it("手札置き場の札の作成も、同じ枠で数える", async () => {
    const { cookie } = await signIn("github", { id: "100", email: "taro@example.com" });
    const ip = crypto.randomUUID();
    const statuses: number[] = [];

    for (let i = 0; i < 101; i++) {
      const response = await request("/api/cards", {
        method: "POST",
        cookie,
        body: card(`札${i}`),
        ip,
      });
      statuses.push(response.status);
    }

    expect(statuses.slice(0, 100).every((status) => status === 201)).toBe(true);
    expect(statuses[100]).toBe(429);
  });

  it("手札の取得は、作成の枠を数えない", async () => {
    const pot = await openPot();
    const ip = crypto.randomUUID();
    const send = (method: "GET" | "POST") =>
      request(`/api/pots/${pot.potId}/hand`, {
        method,
        cookie: pot.cookie,
        body: method === "POST" ? { cards: [card("札")] } : undefined,
        ip,
      });
    for (let i = 0; i < 99; i++) {
      await send("POST");
    }

    for (let i = 0; i < 10; i++) {
      await send("GET");
    }

    // 取得が枠を使っていれば、100回目で 429 になる
    expect((await send("POST")).status).not.toBe(429);
    expect((await send("POST")).status).toBe(429);
  });
});

describe("参加者以外の経路", () => {
  it("許可していないメソッドには、405 と Allow を返す", async () => {
    const pot = await openPot();

    const response = await request(`/api/pots/${pot.potId}/hand`, {
      method: "PUT",
      cookie: pot.cookie,
      body: {},
    });

    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toContain("POST");
  });
});
