import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { assertD1Provisioned, parseProductionVariables } from "./deploy-env.ts";
import { PRODUCTION_D1_ID, UNPROVISIONED_D1_ID } from "./production-d1.ts";

const secretsFile = ".secrets/production.env";

function run(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): void {
  const result = spawnSync(command, args, { stdio: "inherit", env });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

assertD1Provisioned(PRODUCTION_D1_ID, UNPROVISIONED_D1_ID);
if (!existsSync(secretsFile)) {
  throw new Error(`${secretsFile} がありません（.env.example の項目を、本番の値で書きます）`);
}
const { siteUrl } = parseProductionVariables(parseEnv(readFileSync(secretsFile, "utf8")));

// build し直すのは、test:e2e が .cloudflare/output/ を --mode e2e の出力で上書くため。
// シェルの環境変数を引き継ぐが、公開するのは VITE_SITE_URL だけにそろえる（GA は使わない）
run("vite", ["build", "--mode", "production"], {
  ...process.env,
  VITE_SITE_URL: siteUrl,
  VITE_GA_MEASUREMENT_ID: "",
});
// デプロイより先に当てるのは、追加だけのマイグレーションなら、前の版のコードが動いたまま済むため
run("cf", ["d1", "migrations", "apply", PRODUCTION_D1_ID]);
run("cf", ["deploy", "--prebuilt", "--mode", "production", "--secrets-file", secretsFile]);
