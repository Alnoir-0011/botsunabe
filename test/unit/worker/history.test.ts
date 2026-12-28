import { env, exports } from "cloudflare:workers";
import { getSession, origin, signIn } from "@test/worker/sign-in.ts";
import { beforeEach, describe, expect, it } from "vitest";
import type { PotRecordView } from "@/shared/pot-record.ts";

const recordId = "a".repeat(64);

const get = (cookie: string, path: string) =>
  exports.default.fetch(`${origin}/api/history${path}`, {
    headers: { Cookie: cookie, "cf-connecting-ip": crypto.randomUUID() },
  });

async function signInAs(id: string) {
  const { cookie } = await signIn("github", { id, email: `${id}@example.com` });
  const session = await getSession(cookie);
  return { cookie, userId: session?.user.id ?? "" };
}

type Seed = {
  potRecordId?: string;
  closedAt?: number;
  members: { userId: string; cards: string[] }[];
  dishes: { round: number; title: string }[];
};

async function seed({
  potRecordId = recordId,
  closedAt = 1_700_000_000_000,
  members,
  dishes,
}: Seed) {
  const statements = [
    env.DB.prepare("INSERT INTO pot_record (id, closed_at) VALUES (?, ?)").bind(
      potRecordId,
      closedAt,
    ),
  ];
  for (const { round, title } of dishes) {
    statements.push(
      env.DB.prepare(
        "INSERT INTO dish_record (id, pot_record_id, round_number, title, tagline, concept, core_features, yami_point) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ).bind(
        `${potRecordId}-dish-${round}`,
        potRecordId,
        round,
        title,
        `${title}の一言`,
        `${title}の構想`,
        JSON.stringify([`${title}の機能1`, `${title}の機能2`, `${title}の機能3`]),
        `${title}の闇`,
      ),
    );
  }
  for (const { userId, cards } of members) {
    const memberRecordId = `${potRecordId}-member-${userId}`;
    statements.push(
      env.DB.prepare(
        "INSERT INTO member_record (id, pot_record_id, user_id) VALUES (?, ?, ?)",
      ).bind(memberRecordId, potRecordId, userId),
    );
    for (const [index, title] of cards.entries()) {
      const dish = dishes[index];
      if (!dish) {
        continue;
      }
      statements.push(
        env.DB.prepare(
          "INSERT INTO used_card_record (dish_record_id, member_record_id, title, description, reason) VALUES (?, ?, ?, ?, ?)",
        ).bind(
          `${potRecordId}-dish-${dish.round}`,
          memberRecordId,
          title,
          `${title}の説明`,
          `${title}の理由`,
        ),
      );
    }
  }
  await env.DB.batch(statements);
}

beforeEach(async () => {
  await env.DB.exec("DELETE FROM pot_record");
  await env.DB.exec("DELETE FROM user");
});

describe("GET /api/history/:recordId", () => {
  it("未ログインは 401", async () => {
    const response = await get("", `/${recordId}`);

    expect(response.status).toBe(401);
  });

  it("保存してある contents は、古い3列から組み立て直さずに返す", async () => {
    const taro = await signInAs("100");
    await seed({
      closedAt: 1_700_000_000_000,
      members: [{ userId: taro.userId, cards: [] }],
      dishes: [{ round: 1, title: "一品目" }],
    });
    await env.DB.exec("UPDATE dish_record SET contents = '保存した本文'");

    const body = await (await get(taro.cookie, `/${recordId}`)).json<PotRecordView>();

    expect(body.dishes[0]?.contents).toBe("保存した本文");
  });

  it("自分が参加した鍋の記録を、ラウンド順の一品と、それに使われた自分の札で返す", async () => {
    const taro = await signInAs("100");
    await seed({
      closedAt: 1_700_000_000_000,
      members: [{ userId: taro.userId, cards: ["太郎の札1", "太郎の札2"] }],
      dishes: [
        { round: 2, title: "二品目" },
        { round: 1, title: "一品目" },
      ],
    });

    const response = await get(taro.cookie, `/${recordId}`);

    expect(response.status).toBe(200);
    expect(await response.json<PotRecordView>()).toEqual({
      id: recordId,
      closedAt: 1_700_000_000_000,
      dishes: [
        {
          round: 1,
          title: "一品目",
          tagline: "一品目の一言",
          concept: "一品目の構想",
          coreFeatures: ["一品目の機能1", "一品目の機能2", "一品目の機能3"],
          yamiPoint: "一品目の闇",
          contents:
            "## 構想\n\n一品目の構想\n\n## 主な機能\n\n- 一品目の機能1\n- 一品目の機能2\n- 一品目の機能3\n\n## 闇ポイント\n\n一品目の闇",
          usedCard: {
            title: "太郎の札2",
            description: "太郎の札2の説明",
          },
        },
        {
          round: 2,
          title: "二品目",
          tagline: "二品目の一言",
          concept: "二品目の構想",
          coreFeatures: ["二品目の機能1", "二品目の機能2", "二品目の機能3"],
          yamiPoint: "二品目の闇",
          contents:
            "## 構想\n\n二品目の構想\n\n## 主な機能\n\n- 二品目の機能1\n- 二品目の機能2\n- 二品目の機能3\n\n## 闇ポイント\n\n二品目の闇",
          usedCard: {
            title: "太郎の札1",
            description: "太郎の札1の説明",
          },
        },
      ],
    });
  });

  it("同じ鍋の参加者には、それぞれ自分の札だけを返し、ほかの人の札の中身を含めない", async () => {
    const taro = await signInAs("100");
    const hanako = await signInAs("200");
    await seed({
      members: [
        { userId: taro.userId, cards: ["太郎の秘密の札"] },
        { userId: hanako.userId, cards: ["花子の秘密の札"] },
      ],
      dishes: [{ round: 1, title: "一品目" }],
    });

    const forTaro = await (await get(taro.cookie, `/${recordId}`)).text();
    const forHanako = await (await get(hanako.cookie, `/${recordId}`)).text();

    expect(forTaro).toContain("太郎の秘密の札");
    expect(forTaro).not.toContain("花子");
    expect(forHanako).toContain("花子の秘密の札");
    expect(forHanako).not.toContain("太郎");
  });

  it("自分の札が使われなかった一品は、usedCard を null にする", async () => {
    const taro = await signInAs("100");
    await seed({
      members: [{ userId: taro.userId, cards: [] }],
      dishes: [{ round: 1, title: "一品目" }],
    });

    const body = await (await get(taro.cookie, `/${recordId}`)).json<PotRecordView>();

    expect(body.dishes.map((dish) => dish.usedCard)).toEqual([null]);
  });

  it("一品がない鍋の記録は、空の一覧で返す", async () => {
    const taro = await signInAs("100");
    await seed({ members: [{ userId: taro.userId, cards: [] }], dishes: [] });

    const body = await (await get(taro.cookie, `/${recordId}`)).json<PotRecordView>();

    expect(body.dishes).toEqual([]);
  });

  it("参加していない人の記録と、存在しない記録は、区別のつかない 404", async () => {
    const taro = await signInAs("100");
    const hanako = await signInAs("200");
    await seed({
      members: [{ userId: taro.userId, cards: ["太郎の札"] }],
      dishes: [{ round: 1, title: "一品目" }],
    });

    const others = await get(hanako.cookie, `/${recordId}`);
    const missing = await get(hanako.cookie, `/${"b".repeat(64)}`);

    expect(others.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(await others.text()).toBe(await missing.text());
  });

  it.each(["abc", "A".repeat(64), "g".repeat(64), "a".repeat(63), "a".repeat(65), "%2e%2e"])(
    "形式の違う ID（%s）は 404",
    async (id) => {
      const taro = await signInAs("100");

      const response = await get(taro.cookie, `/${id}`);

      expect(response.status).toBe(404);
    },
  );

  it("応答に、割り当て、味付け、参加者、札ごとの使い方の項目を含めない", async () => {
    const taro = await signInAs("100");
    await seed({
      members: [{ userId: taro.userId, cards: ["太郎の札"] }],
      dishes: [{ round: 1, title: "一品目" }],
    });

    const body = await (await get(taro.cookie, `/${recordId}`)).json<PotRecordView>();

    expect(Object.keys(body).sort()).toEqual(["closedAt", "dishes", "id"]);
    expect(Object.keys(body.dishes[0] ?? {}).sort()).toEqual([
      "concept",
      "contents",
      "coreFeatures",
      "round",
      "tagline",
      "title",
      "usedCard",
      "yamiPoint",
    ]);
  });
});

type Page = {
  records: { id: string; closedAt: number; dishes: { round: number; title: string }[] }[];
  nextCursor: string | null;
  total: number;
};

const idOf = (index: number) => index.toString(16).padStart(64, "0");

const list = async (cookie: string, query = "") => {
  const response = await get(cookie, query);
  return { response, page: await response.json<Page>() };
};

describe("GET /api/history", () => {
  it("未ログインは 401", async () => {
    const response = await get("", "");

    expect(response.status).toBe(401);
  });

  it("参加した鍋がなければ、空の一覧を返す", async () => {
    const taro = await signInAs("100");

    const { page } = await list(taro.cookie);

    expect(page).toEqual({ records: [], nextCursor: null, total: 0 });
  });

  it("自分が参加した鍋だけを、閉じた日時の新しい順に、一品の名前をラウンド順につけて返す", async () => {
    const taro = await signInAs("100");
    const hanako = await signInAs("200");
    await seed({
      potRecordId: idOf(1),
      closedAt: 1_000,
      members: [{ userId: taro.userId, cards: [] }],
      dishes: [{ round: 1, title: "古い鍋の一品" }],
    });
    await seed({
      potRecordId: idOf(2),
      closedAt: 3_000,
      members: [{ userId: taro.userId, cards: [] }],
      dishes: [
        { round: 2, title: "新しい鍋の二品目" },
        { round: 1, title: "新しい鍋の一品目" },
      ],
    });
    await seed({
      potRecordId: idOf(3),
      closedAt: 2_000,
      members: [{ userId: hanako.userId, cards: [] }],
      dishes: [{ round: 1, title: "花子だけの鍋" }],
    });

    const { response, page } = await list(taro.cookie);

    expect(response.status).toBe(200);
    expect(page).toEqual({
      records: [
        {
          id: idOf(2),
          closedAt: 3_000,
          dishes: [
            { round: 1, title: "新しい鍋の一品目" },
            { round: 2, title: "新しい鍋の二品目" },
          ],
        },
        { id: idOf(1), closedAt: 1_000, dishes: [{ round: 1, title: "古い鍋の一品" }] },
      ],
      nextCursor: null,
      total: 2,
    });
  });

  it("ほかの人の鍋の一品の名前も、札も、含めない", async () => {
    const taro = await signInAs("100");
    const hanako = await signInAs("200");
    await seed({
      potRecordId: idOf(1),
      members: [{ userId: hanako.userId, cards: ["花子の秘密の札"] }],
      dishes: [{ round: 1, title: "花子だけの鍋" }],
    });

    const text = await (await get(taro.cookie, "")).text();

    expect(text).not.toContain("花子");
    expect(text).not.toContain(idOf(1));
  });

  it("同じ鍋に参加した人には、それぞれの履歴に、同じ鍋が出る", async () => {
    const taro = await signInAs("100");
    const hanako = await signInAs("200");
    await seed({
      potRecordId: idOf(1),
      members: [
        { userId: taro.userId, cards: [] },
        { userId: hanako.userId, cards: [] },
      ],
      dishes: [{ round: 1, title: "みんなの鍋" }],
    });

    const forTaro = (await list(taro.cookie)).page.records.map((record) => record.id);
    const forHanako = (await list(hanako.cookie)).page.records.map((record) => record.id);

    expect(forTaro).toEqual([idOf(1)]);
    expect(forHanako).toEqual([idOf(1)]);
  });

  it("一品がない鍋は、dishes を空にして返す", async () => {
    const taro = await signInAs("100");
    await seed({
      potRecordId: idOf(1),
      members: [{ userId: taro.userId, cards: [] }],
      dishes: [],
    });

    const { page } = await list(taro.cookie);

    expect(page.records).toEqual([{ id: idOf(1), closedAt: 1_700_000_000_000, dishes: [] }]);
  });

  it("20件ずつ返し、nextCursor で続きを取れる。同じ日時の鍋も、取りこぼさず、重複しない", async () => {
    const taro = await signInAs("100");
    for (let index = 1; index <= 25; index++) {
      await seed({
        potRecordId: idOf(index),
        closedAt: 1_000 * Math.ceil(index / 5),
        members: [{ userId: taro.userId, cards: [] }],
        dishes: [{ round: 1, title: `鍋${index}` }],
      });
    }

    const first = (await list(taro.cookie)).page;
    const second = (await list(taro.cookie, `?cursor=${first.nextCursor}`)).page;

    expect(first.records).toHaveLength(20);
    expect(first.nextCursor).not.toBeNull();
    // 何ページ目でも、自分が参加した鍋の総数
    expect(first.total).toBe(25);
    expect(second.total).toBe(25);
    expect(second.records).toHaveLength(5);
    expect(second.nextCursor).toBeNull();
    const ids = [...first.records, ...second.records].map((record) => record.id);
    expect(new Set(ids).size).toBe(25);
    const expected = Array.from({ length: 25 }, (_, index) => index + 1)
      .sort((a, b) => Math.ceil(b / 5) - Math.ceil(a / 5) || b - a)
      .map(idOf);
    expect(ids).toEqual(expected);
  });

  it("ちょうど20件なら、nextCursor は null", async () => {
    const taro = await signInAs("100");
    for (let index = 1; index <= 20; index++) {
      await seed({
        potRecordId: idOf(index),
        closedAt: index,
        members: [{ userId: taro.userId, cards: [] }],
        dishes: [],
      });
    }

    const { page } = await list(taro.cookie);

    expect(page.records).toHaveLength(20);
    expect(page.nextCursor).toBeNull();
  });

  it.each([
    "?cursor=abc",
    "?cursor=",
    `?cursor=1000_${"A".repeat(64)}`,
    `?cursor=1000_${"a".repeat(63)}`,
    `?cursor=_${"a".repeat(64)}`,
  ])("形式の違う cursor（%s）は 400", async (query) => {
    const taro = await signInAs("100");

    const response = await get(taro.cookie, query);

    expect(response.status).toBe(400);
  });
});
