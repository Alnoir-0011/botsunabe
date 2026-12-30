import { buildDishContents } from "../src/worker/pot/dish-contents.ts";

export type Statement = { sql: string; params: string[] };

// 文ごとの結果の行を返す
export type RunStatements = (statements: Statement[]) => Promise<Record<string, unknown>[][]>;

// 1回の呼び出しに載せる文を区切るのは、文をコマンドの引数で渡すため、長すぎると起動できないため
const statementsPerRun = 20;

const selectUnconverted: Statement = {
  sql: "SELECT id, concept, core_features, yami_point FROM dish_record WHERE contents = ''",
  params: [],
};

async function unconvertedRows(run: RunStatements) {
  const [rows] = await run([selectUnconverted]);
  if (!rows) {
    throw new Error("D1 の応答に、問い合わせの結果がありません");
  }
  return rows;
}

function text(row: Record<string, unknown>, column: string): string {
  const value = row[column];
  // 値をエラーに含めないのは、人の書いた内容が端末のログに残るため
  if (typeof value !== "string") {
    throw new Error(`dish_record の ${column} を読めません`);
  }
  return value;
}

function update(row: Record<string, unknown>): Statement {
  const id = text(row, "id");
  const concept = text(row, "concept");
  const coreFeatures = text(row, "core_features");
  const yamiPoint = text(row, "yami_point");
  let contents: string;
  try {
    contents = buildDishContents({
      concept,
      coreFeatures: JSON.parse(coreFeatures) as string[],
      yamiPoint,
    });
  } catch {
    // 元の例外を添えないのは、JSON.parse のメッセージに、読んだ値の一部が入るため
    throw new Error(`dish_record の ${id} を組み立てられません（core_features を確かめる）`);
  }
  // contents が空の条件を付けるのは、読んだあとに変換された行を上書きしないため
  return {
    sql: "UPDATE dish_record SET contents = ? WHERE id = ? AND contents = ''",
    params: [contents, id],
  };
}

export async function convertDishContents(
  run: RunStatements,
  { apply }: { apply: boolean },
): Promise<{ found: number; remaining: number }> {
  const rows = await unconvertedRows(run);
  if (!apply) {
    return { found: rows.length, remaining: rows.length };
  }
  // 書き込む前にすべて組み立てるのは、読めない行があるときに、一部だけ変換した状態にしないため
  const updates = rows.map(update);
  for (let start = 0; start < updates.length; start += statementsPerRun) {
    await run(updates.slice(start, start + statementsPerRun));
  }
  return { found: rows.length, remaining: (await unconvertedRows(run)).length };
}
