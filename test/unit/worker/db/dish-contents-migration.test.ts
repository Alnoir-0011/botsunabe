import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { buildDishContents } from "@/worker/pot/dish-contents.ts";

const conversion = env.TEST_MIGRATIONS.find(({ name }) => name.includes("convert_dish_contents"));

const convert = async () => {
  for (const query of conversion?.queries ?? []) {
    await env.DB.prepare(query).run();
  }
};

type Parts = { concept: string; coreFeatures: string[]; yamiPoint: string };

// 列を足す前の版の Worker と同じく、contents を指定せずに書く
const insertOldDish = (id: string, { concept, coreFeatures, yamiPoint }: Parts, round = 1) =>
  env.DB.prepare(
    "INSERT INTO dish_record (id, pot_record_id, round_number, title, tagline, concept, core_features, yami_point) VALUES (?, 'pot', ?, '名前', '一言', ?, ?, ?)",
  )
    .bind(id, round, concept, JSON.stringify(coreFeatures), yamiPoint)
    .run();

const contentsOf = async (id: string) =>
  (
    await env.DB.prepare("SELECT contents FROM dish_record WHERE id = ?")
      .bind(id)
      .first<{ contents: string }>()
  )?.contents;

const plain: Parts = { concept: "構想", coreFeatures: ["一", "二", "三"], yamiPoint: "闇" };

beforeEach(async () => {
  await env.DB.exec("DELETE FROM pot_record");
  await env.DB.exec("DELETE FROM user");
  await env.DB.exec("INSERT INTO pot_record (id, closed_at) VALUES ('pot', 0)");
});

describe("今ある一品の記録の変換", () => {
  it.each<[string, Parts]>([
    ["記号を含まない文", plain],
    [
      "改行",
      { concept: "1行目\r\n2行目\n\n4行目", coreFeatures: ["a\nb", "c", "d"], yamiPoint: "e\nf" },
    ],
    ["単独の CR", { concept: "a\rb\r\r\nc", coreFeatures: ["d\re", "f", "g"], yamiPoint: "h\ri" }],
    [
      "ASCII の記号すべて",
      {
        concept: "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~",
        coreFeatures: ["# 見出し", "- 箇条書き", "1. 番号"],
        yamiPoint: "\\",
      },
    ],
    [
      "リンク、画像、HTML、絵文字",
      {
        concept: "[リンク](https://example.com) ![画像](x.png)",
        coreFeatures: ["<img src=x onerror=alert(1)>", "&amp;", "👨‍👩‍👧 絵文字"],
        yamiPoint: "<script>alert(1)</script>",
      },
    ],
  ])("変換の SQL は、組み立ての関数と同じ結果にする（%s）", async (_name, parts) => {
    await insertOldDish("dish", parts);

    await convert();

    expect(await contentsOf("dish")).toBe(buildDishContents(parts));
  });

  it("2回実行しても結果が変わらず、あとから前の版が書いた行だけを変換する", async () => {
    await insertOldDish("first", plain);
    await convert();
    await env.DB.exec("UPDATE dish_record SET contents = '変換済み' WHERE id = 'first'");
    await insertOldDish("second", plain, 2);

    await convert();

    expect(await contentsOf("first")).toBe("変換済み");
    expect(await contentsOf("second")).toBe(buildDishContents(plain));
  });

  it("件数、残りの列、使われた札の記録を変えない", async () => {
    await env.DB.exec("INSERT INTO user (id, name, email) VALUES ('u', 'n', 'u@example.com')");
    await env.DB.exec(
      "INSERT INTO member_record (id, pot_record_id, user_id) VALUES ('m', 'pot', 'u')",
    );
    await insertOldDish("dish", plain);
    await env.DB.exec(
      "INSERT INTO used_card_record (dish_record_id, member_record_id, title, description, reason) VALUES ('dish', 'm', '札', '説明', '理由')",
    );
    const snapshot = async () => [
      (
        await env.DB.prepare(
          "SELECT id, pot_record_id, round_number, title, tagline, concept, core_features, yami_point FROM dish_record",
        ).all()
      ).results,
      (await env.DB.prepare("SELECT * FROM used_card_record").all()).results,
    ];
    const before = await snapshot();

    await convert();

    expect(await snapshot()).toEqual(before);
  });
});
