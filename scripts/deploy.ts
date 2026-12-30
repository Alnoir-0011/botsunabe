import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { parseProductionVariables, pickWorkerSecrets } from "./deploy-env.ts";

const variablesFile = ".secrets/production.env";

function run(command: string, args: string[], env: NodeJS.ProcessEnv): void {
  const result = spawnSync(command, args, { stdio: "inherit", env });
  if (result.status !== 0) {
    throw new Error(`${command} が失敗しました（終了コード ${result.status ?? "なし"}）`);
  }
}

if (!existsSync(variablesFile)) {
  throw new Error(
    `${variablesFile} がありません（${variablesFile}.example をコピーして、本番の値で埋めます）`,
  );
}
const variables = parseEnv(readFileSync(variablesFile, "utf8"));
const { siteUrl, databaseId, measurementId, siteVerification, openAiModel, openAiReasoningEffort } =
  parseProductionVariables(variables);

// 本番の D1 の ID は、cloudflare.config.ts が環境変数から読む。
// シェルの環境変数を引き継ぎ、ビルドと設定にだけ使う値を足す。
// 測定 ID、確認コード、OpenAI の設定を、未設定でも必ず渡すのは、シェルや .env の値が、意図せず本番のビルドに入らないため
const env = {
  ...process.env,
  VITE_SITE_URL: siteUrl,
  VITE_GA_MEASUREMENT_ID: measurementId,
  VITE_GOOGLE_SITE_VERIFICATION: siteVerification,
  PRODUCTION_D1_ID: databaseId,
  OPENAI_MODEL: openAiModel,
  OPENAI_REASONING_EFFORT: openAiReasoningEffort,
};

// 変数のファイルをそのまま渡さないのは、cf deploy がファイルの全部のキーをシークレットとしてアップロードするため。
// JSON にするのは、dotenv だと値の $ を展開されて、シークレットが変わるため。
// 一時ファイルは、自分だけが読める場所（mkdtemp は 0700）に置き、終わったら消す
const workDir = mkdtempSync(join(tmpdir(), "botsunabe-deploy-"));
const secretsFile = join(workDir, "secrets.json");
writeFileSync(secretsFile, JSON.stringify(pickWorkerSecrets(variables)), { mode: 0o600 });

try {
  // build し直すのは、test:e2e が .cloudflare/output/ を --mode e2e の出力で上書くため
  run("vite", ["build", "--mode", "production"], env);
  // デプロイより先に当てるのは、追加だけのマイグレーションなら、前の版のコードが動いたまま済むため
  run("cf", ["d1", "migrations", "apply", databaseId], env);
  run("cf", ["deploy", "--prebuilt", "--mode", "production", "--secrets-file", secretsFile], env);
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
