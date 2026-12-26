import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import { parseProductionVariables } from "./deploy-env.ts";
import { convertDishContents, type RunStatements } from "./dish-contents-conversion.ts";

const variablesFile = ".secrets/production.env";

// 書き込みに --apply を求めるのは、開発用の DB のつもりで実行しても、本番に書かれないようにするため
const { values } = parseArgs({ options: { apply: { type: "boolean", default: false } } });

if (!existsSync(variablesFile)) {
  throw new Error(`${variablesFile} がありません`);
}
const { databaseId } = parseProductionVariables(parseEnv(readFileSync(variablesFile, "utf8")));

const run: RunStatements = async (statements) => {
  const batch = JSON.stringify(
    statements.map(({ sql, params }) => (params.length > 0 ? { sql, params } : { sql })),
  );
  const result = spawnSync("cf", ["d1", "query", databaseId, "--batch", batch], {
    encoding: "utf8",
    // 標準出力だけを受け取るのは、認証やエラーの案内を端末に出したまま、結果の JSON を読むため
    stdio: ["inherit", "pipe", "inherit"],
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PRODUCTION_D1_ID: databaseId },
  });
  if (result.status !== 0) {
    // result.error をそのまま添えないのは、spawnargs に本文が入っていて、端末に出るため
    const reason = result.error?.message ?? `終了コード ${result.status ?? "なし"}`;
    throw new Error(`cf d1 query が失敗しました（${reason}）`);
  }
  let output: unknown;
  try {
    output = JSON.parse(result.stdout);
  } catch {
    // 元の例外を添えないのは、JSON.parse のメッセージに、応答の本文の一部が入るため
    throw new Error("cf d1 query の応答を JSON として読めません");
  }
  if (
    !Array.isArray(output) ||
    output.length !== statements.length ||
    !output.every((entry) => entry?.success === true && Array.isArray(entry.results))
  ) {
    throw new Error("cf d1 query の応答が、想定した形ではありません");
  }
  return output.map((entry) => entry.results);
};

const { apply } = values;
const { found, remaining } = await convertDishContents(run, { apply });
console.log(`未変換の一品の記録: ${found}件`);
if (apply) {
  console.log(`変換後に残った未変換の記録: ${remaining}件`);
  if (remaining > 0) {
    process.exitCode = 1;
  }
} else if (found > 0) {
  console.log("書き込んでいません。変換するには --apply を付けて実行します");
}
