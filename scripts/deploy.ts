import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { parseProductionVariables } from "./deploy-env.ts";

const secretsFile = ".secrets/production.env";

function run(command: string, args: string[], env: NodeJS.ProcessEnv): void {
  const result = spawnSync(command, args, { stdio: "inherit", env });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

if (!existsSync(secretsFile)) {
  throw new Error(
    `${secretsFile} がありません（${secretsFile}.example をコピーして、本番の値で埋めます）`,
  );
}
const { siteUrl, databaseId } = parseProductionVariables(
  parseEnv(readFileSync(secretsFile, "utf8")),
);

// 本番の D1 の ID は、cloudflare.config.ts が環境変数から読む。
// シェルの環境変数を引き継ぐが、渡す値は、公開してよい VITE_SITE_URL と D1 の ID だけにそろえる（GA は使わない）
const env = {
  ...process.env,
  VITE_SITE_URL: siteUrl,
  VITE_GA_MEASUREMENT_ID: "",
  PRODUCTION_D1_ID: databaseId,
};

// build し直すのは、test:e2e が .cloudflare/output/ を --mode e2e の出力で上書くため
run("vite", ["build", "--mode", "production"], env);
// デプロイより先に当てるのは、追加だけのマイグレーションなら、前の版のコードが動いたまま済むため
run("cf", ["d1", "migrations", "apply", databaseId], env);
run("cf", ["deploy", "--prebuilt", "--mode", "production", "--secrets-file", secretsFile], env);
