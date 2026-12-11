import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// setupFiles は複数回実行されうるが、適用済みかを判定するガードは置かない。
// applyD1Migrations が未適用のマイグレーションだけを当てるため。
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
