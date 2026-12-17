import { env, exports } from "cloudflare:workers";
import { origin, signIn } from "@test/worker/sign-in.ts";
import { beforeEach, describe, expect, it } from "vitest";

type Card = { id: string; title: string; description: string; reason: string };

const validCard = { title: "没鍋", description: "没ネタを煮込む", reason: "作る時間がなかった" };

function request(
  cookie: string,
  path: string,
  init: { method?: string; body?: unknown; ip?: string } = {},
) {
  return exports.default.fetch(`${origin}/api/cards${path}`, {
    method: init.method ?? "GET",
    headers: {
      Cookie: cookie,
      Origin: origin,
      // IP を呼び出しごとに変えるのは、作成の回数制限（1 IP あたり 60 秒に 100 回）に、ほかのテストが巻き込まれないため
      "cf-connecting-ip": init.ip ?? crypto.randomUUID(),
      ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

async function createCard(cookie: string, body: object = validCard) {
  const response = await request(cookie, "", { method: "POST", body });
  return (await response.json<{ card: Card }>()).card;
}

async function list(cookie: string, query = "") {
  const response = await request(cookie, query);
  return response.json<{ cards: Card[]; nextCursor: string | null; total: number }>();
}

const cardRows = () => env.DB.prepare("SELECT title, description, reason FROM card").all();

let taro: string;
let hanako: string;

beforeEach(async () => {
  await env.DB.exec("DELETE FROM user");
  taro = (await signIn("github", { id: "100", email: "taro@example.com" })).cookie;
  hanako = (await signIn("github", { id: "200", email: "hanako@example.com" })).cookie;
});

describe("未ログイン", () => {
  it.each([
    ["GET", "", undefined],
    ["POST", "", validCard],
    ["PUT", "/any", validCard],
    ["DELETE", "/any", undefined],
  ])("%s %s は 401 を返す", async (method, path, body) => {
    const response = await request("", path, { method, body });

    expect(response.status).toBe(401);
  });
});

describe("札の作成", () => {
  it("201 で、作った札を返す", async () => {
    const response = await request(taro, "", { method: "POST", body: validCard });

    expect(response.status).toBe(201);
    expect((await response.json<{ card: Card }>()).card).toEqual({
      id: expect.any(String),
      ...validCard,
    });
  });

  it("前後の空白を除いて保存する", async () => {
    await createCard(taro, { ...validCard, title: "  没鍋 " });

    expect(await list(taro)).toMatchObject({ cards: [{ title: "没鍋" }] });
  });

  it("HTML を含む札は、そのまま保存して返す", async () => {
    const html = "<img src=x onerror=alert(1)>";

    await createCard(taro, { ...validCard, description: html });

    expect(await list(taro)).toMatchObject({ cards: [{ description: html }] });
  });

  it("説明と理由には改行を使える", async () => {
    await createCard(taro, { ...validCard, description: "1行目\r\n2行目", reason: "a\nb" });

    expect(await list(taro)).toMatchObject({
      cards: [{ description: "1行目\n2行目", reason: "a\nb" }],
    });
  });

  it.each([
    ["タイトルが41字", { ...validCard, title: "あ".repeat(41) }],
    ["説明が141字", { ...validCard, description: "あ".repeat(141) }],
    ["理由が141字", { ...validCard, reason: "あ".repeat(141) }],
    ["タイトルが空白だけ", { ...validCard, title: "  " }],
    ["タイトルに改行", { ...validCard, title: "a\nb" }],
    ["説明に制御文字", { ...validCard, description: "a\u0000b" }],
    ["項目が足りない", { title: "a", description: "b" }],
    ["余分な項目", { ...validCard, ownerId: "x" }],
    ["文字列でない項目", { ...validCard, title: 1 }],
  ])("%sは 400 で、保存しない", async (_case, body) => {
    const response = await request(taro, "", { method: "POST", body });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Bad Request" });
    expect((await cardRows()).results).toEqual([]);
  });

  it("JSON でない本文は 400 を返す", async () => {
    const response = await exports.default.fetch(`${origin}/api/cards`, {
      method: "POST",
      headers: { Cookie: taro, Origin: origin, "Content-Type": "application/json" },
      body: "{",
    });

    expect(response.status).toBe(400);
  });

  it("絵文字は、UTF-16 の長さでなくコードポイントで数える", async () => {
    const response = await request(taro, "", {
      method: "POST",
      body: { ...validCard, title: "🍲".repeat(40) },
    });

    expect(response.status).toBe(201);
  });
});

describe("札の一覧", () => {
  it("自分の札だけを、新しい順に返す", async () => {
    await createCard(taro, { ...validCard, title: "古い" });
    await createCard(hanako, { ...validCard, title: "他人の札" });
    await createCard(taro, { ...validCard, title: "新しい" });

    const { cards } = await list(taro);

    expect(cards.map((card) => card.title)).toEqual(["新しい", "古い"]);
  });

  it("20件ずつ返し、続きを nextCursor で取れる", async () => {
    for (let i = 0; i < 45; i++) {
      await createCard(taro, { ...validCard, title: `札${i}` });
    }

    const first = await list(taro);
    const second = await list(taro, `?cursor=${first.nextCursor}`);
    const third = await list(taro, `?cursor=${second.nextCursor}`);

    const titles = [...first.cards, ...second.cards, ...third.cards].map((card) => card.title);
    expect([first.cards.length, second.cards.length, third.cards.length]).toEqual([20, 20, 5]);
    expect(titles).toEqual(Array.from({ length: 45 }, (_, i) => `札${44 - i}`));
    expect([first.nextCursor === null, second.nextCursor === null, third.nextCursor]).toEqual([
      false,
      false,
      null,
    ]);
  });

  it("ちょうど20件なら、nextCursor は null", async () => {
    for (let i = 0; i < 20; i++) {
      await createCard(taro);
    }

    expect((await list(taro)).nextCursor).toBeNull();
  });

  it("1ページ目に、自分の札の総数を total で返す", async () => {
    for (let i = 0; i < 25; i++) {
      await createCard(taro);
    }

    const first = await list(taro);

    expect(first.total).toBe(25);
  });

  it("cursor 付きの2ページ目にも、1ページ目と同じ総数を total で返す", async () => {
    for (let i = 0; i < 25; i++) {
      await createCard(taro);
    }
    const first = await list(taro);

    const second = await list(taro, `?cursor=${first.nextCursor}`);

    expect(second.total).toBe(25);
  });

  it("total に、他人の札を数えない", async () => {
    await createCard(taro);
    await createCard(taro);
    await createCard(hanako);

    const { total } = await list(taro);

    expect(total).toBe(2);
  });

  it("札が1件もないときは、total が 0 で、cards は空、nextCursor は null", async () => {
    const body = await list(taro);

    expect(body).toEqual({ cards: [], nextCursor: null, total: 0 });
  });

  it("札を作成して取り直すと、total が1増える", async () => {
    await createCard(taro);
    const before = await list(taro);

    await createCard(taro);
    const after = await list(taro);

    expect(after.total - before.total).toBe(1);
  });

  it("札を削除して取り直すと、total が1減る", async () => {
    const created = await createCard(taro);
    await createCard(taro);
    const before = await list(taro);

    await request(taro, `/${created.id}`, { method: "DELETE" });
    const after = await list(taro);

    expect(before.total - after.total).toBe(1);
  });

  it("同じミリ秒に作った札も、取りこぼさず重複しない", async () => {
    for (let i = 0; i < 25; i++) {
      await createCard(taro, { ...validCard, title: `札${i}` });
    }
    await env.DB.exec("UPDATE card SET created_at = 1000");

    const first = await list(taro);
    const second = await list(taro, `?cursor=${first.nextCursor}`);

    const ids = [...first.cards, ...second.cards].map((card) => card.id);
    expect(new Set(ids).size).toBe(25);
  });

  it("他人の札の続きを、カーソルでたどれない", async () => {
    for (let i = 0; i < 21; i++) {
      await createCard(hanako);
    }
    const hanakoFirst = await list(hanako);

    const { cards } = await list(taro, `?cursor=${hanakoFirst.nextCursor}`);

    expect(cards).toEqual([]);
  });

  it.each([
    ["区切りがない", "abc"],
    ["作成日時が16桁", `${"1".repeat(16)}_${crypto.randomUUID()}`],
    ["ID が大文字", `1000_${crypto.randomUUID().toUpperCase()}`],
    ["ID が短い", "1000_abc"],
    ["空", ""],
  ])("形式の違うカーソル（%s）は 400 を返す", async (_case, cursor) => {
    const response = await request(taro, `?cursor=${cursor}`);

    expect(response.status).toBe(400);
  });

  it("札の本文以外（持ち主の ID など）は返さない", async () => {
    await createCard(taro);

    const { cards } = await list(taro);

    expect(Object.keys(cards[0] ?? {}).sort()).toEqual(["description", "id", "reason", "title"]);
  });
});

describe("本文の大きさ", () => {
  it.each(["POST", "PUT"])("%s の本文が大きすぎると 413 を返し、中身を見ない", async (method) => {
    const created = await createCard(taro);
    const body = { ...validCard, title: "a".repeat(9 * 1024) };

    const response = await request(taro, method === "PUT" ? `/${created.id}` : "", {
      method,
      body,
    });

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "Content Too Large" });
    expect((await list(taro)).cards).toEqual([created]);
  });
});

describe("札の更新", () => {
  it("updated_at だけを更新し、created_at は変えない", async () => {
    const created = await createCard(taro);
    await env.DB.exec("UPDATE card SET created_at = 1000, updated_at = 1000");

    await request(taro, `/${created.id}`, { method: "PUT", body: validCard });

    const row = await env.DB.prepare("SELECT created_at, updated_at FROM card").first<{
      created_at: number;
      updated_at: number;
    }>();
    expect(row?.created_at).toBe(1000);
    expect(row?.updated_at).toBeGreaterThan(1000);
  });

  it("3項目を書き換えて、書き換えた札を返す", async () => {
    const created = await createCard(taro);
    const next = { title: "新", description: "新しい説明", reason: "新しい理由" };

    const response = await request(taro, `/${created.id}`, { method: "PUT", body: next });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ card: { id: created.id, ...next } });
    expect((await list(taro)).cards).toEqual([{ id: created.id, ...next }]);
  });

  it("不正な入力は 400 で、札は変わらない", async () => {
    const created = await createCard(taro);

    const response = await request(taro, `/${created.id}`, {
      method: "PUT",
      body: { ...validCard, title: "" },
    });

    expect(response.status).toBe(400);
    expect((await list(taro)).cards).toEqual([created]);
  });

  it("他人の札は 404 で、札は変わらない", async () => {
    const created = await createCard(hanako);

    const response = await request(taro, `/${created.id}`, {
      method: "PUT",
      body: { title: "乗っ取り", description: "x", reason: "y" },
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not Found" });
    expect((await list(hanako)).cards).toEqual([created]);
  });

  it("存在しない札は 404", async () => {
    const response = await request(taro, "/missing", { method: "PUT", body: validCard });

    expect(response.status).toBe(404);
  });
});

describe("札の削除", () => {
  it("204 を返し、札を消す", async () => {
    const created = await createCard(taro);

    const response = await request(taro, `/${created.id}`, { method: "DELETE" });

    expect(response.status).toBe(204);
    expect((await list(taro)).cards).toEqual([]);
  });

  it("他人の札は 404 で、札は残る", async () => {
    const created = await createCard(hanako);

    const response = await request(taro, `/${created.id}`, { method: "DELETE" });

    expect(response.status).toBe(404);
    expect((await list(hanako)).cards).toEqual([created]);
  });

  it("存在しない札は 404", async () => {
    const response = await request(taro, "/missing", { method: "DELETE" });

    expect(response.status).toBe(404);
  });
});

describe("経路", () => {
  it("受け付けないメソッドは 405 を返す", async () => {
    const response = await request(taro, "", { method: "DELETE" });

    expect(response.status).toBe(405);
  });

  it("ユーザーを消すと、その人の札も消える", async () => {
    await createCard(taro);

    await env.DB.exec("DELETE FROM user WHERE email = 'taro@example.com'");

    expect((await cardRows()).results).toEqual([]);
  });
});
