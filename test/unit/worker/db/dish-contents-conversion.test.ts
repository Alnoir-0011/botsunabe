import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { buildDishContents } from "@/worker/pot/dish-contents.ts";
import {
  convertDishContents,
  type RunStatements,
} from "../../../../scripts/dish-contents-conversion.ts";

const run: RunStatements = async (statements) => {
  const results = await env.DB.batch<Record<string, unknown>>(
    statements.map(({ sql, params }) => env.DB.prepare(sql).bind(...params)),
  );
  return results.map((result) => result.results);
};

const parts = { concept: "1行目\n# 2行目", coreFeatures: ["一", "二", "三"], yamiPoint: "闇" };

// 列を足す前の版の Worker と同じく、contents を指定せずに書く
const insertOldDish = (round: number, coreFeatures = JSON.stringify(parts.coreFeatures)) =>
  env.DB.prepare(
    "INSERT INTO dish_record (id, pot_record_id, round_number, title, tagline, concept, core_features, yami_point) VALUES (?, 'pot', ?, '名前', '一言', ?, ?, ?)",
  )
    .bind(`dish${round}`, round, parts.concept, coreFeatures, parts.yamiPoint)
    .run();

const storedContents = async () =>
  (
    await env.DB.prepare("SELECT contents FROM dish_record ORDER BY round_number").all<{
      contents: string;
    }>()
  ).results.map((row) => row.contents);

beforeEach(async () => {
  await env.DB.exec("DELETE FROM pot_record");
  await env.DB.exec("INSERT INTO pot_record (id, closed_at) VALUES ('pot', 0)");
});

describe("今ある一品の記録の変換", () => {
  it("未変換の記録を、Worker と同じ組み立てで、すべて変換する", async () => {
    for (let round = 1; round <= 45; round++) {
      await insertOldDish(round);
    }

    const result = await convertDishContents(run, { apply: true });

    expect(result).toEqual({ found: 45, remaining: 0 });
    expect(await storedContents()).toEqual(Array(45).fill(buildDishContents(parts)));
  });

  it("変換済みの記録は、上書きしない", async () => {
    await insertOldDish(1);
    await env.DB.exec("UPDATE dish_record SET contents = '変換済み'");

    const result = await convertDishContents(run, { apply: true });

    expect(result).toEqual({ found: 0, remaining: 0 });
    expect(await storedContents()).toEqual(["変換済み"]);
  });

  it("apply を指定しなければ、件数を返すだけで書き込まない", async () => {
    await insertOldDish(1);

    const result = await convertDishContents(run, { apply: false });

    expect(result).toEqual({ found: 1, remaining: 1 });
    expect(await storedContents()).toEqual([""]);
  });

  it("読んだあとに変換された記録は、上書きしない", async () => {
    await insertOldDish(1);
    const convertedAfterSelect: RunStatements = async (statements) => {
      const results = await run(statements);
      if (statements[0]?.sql.startsWith("SELECT")) {
        await env.DB.exec("UPDATE dish_record SET contents = '先に変換'");
      }
      return results;
    };

    await convertDishContents(convertedAfterSelect, { apply: true });

    expect(await storedContents()).toEqual(["先に変換"]);
  });

  it("読めない記録があるときは、1件も書き込まない", async () => {
    await insertOldDish(1);
    await insertOldDish(2, "壊れた値");

    const error = await convertDishContents(run, { apply: true }).catch((e: unknown) => e);

    expect(error).toEqual(
      new Error("dish_record の dish2 を組み立てられません（core_features を確かめる）"),
    );
    expect(error).not.toHaveProperty("cause");

    expect(await storedContents()).toEqual(["", ""]);
  });
});
