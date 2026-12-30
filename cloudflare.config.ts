import { bindings, defineConfig, exports } from "cf/config";
import { loadEnv } from "vite";
import { E2E_OPENAI_BASE_URL } from "./scripts/e2e-openai-stub.ts";
import { LOCAL_D1_ID } from "./scripts/local-d1.ts";
import { openAiVariablesFor, parseOpenAiSettings } from "./scripts/openai-settings.ts";
import * as entrypoint from "./src/worker/index.ts" with { type: "cf-worker" };

// 環境変数にするのは、本番の変数（.secrets/production.env）を1か所にそろえるため。
// 未設定で本番のビルドを通さないのは、ローカル用の ID のまま本番へ上げないため
function productionD1Id(): string {
  const id = process.env.PRODUCTION_D1_ID;
  if (!id) {
    throw new Error("PRODUCTION_D1_ID が未設定です（.secrets/production.env）");
  }
  return id;
}

// 開発で process.env でなく loadEnv を使うのは、設定ファイルの評価に .env の値が入らないため
function openAiBindings(mode: string | undefined) {
  const { model, reasoningEffort } = parseOpenAiSettings(
    openAiVariablesFor(mode, process.env, () => loadEnv("development", process.cwd(), "OPENAI_")),
  );
  return {
    OPENAI_MODEL: bindings.text(model),
    OPENAI_REASONING_EFFORT: bindings.text(reasoningEffort),
  };
}

export default defineConfig(({ mode }) => ({
  worker: {
    name: "botsunabe",
    compatibilityDate: "2026-12-01",
    entrypoint,
    // 呼び出しログを切るのは、リクエストの URL を記録するため、経路に入る招待トークン（/api/invites/<トークン>）がログに残るため。
    // エラーとアプリが出すログ（エラーの名前とクエリだけ）は残る
    observability: {
      logs: { enabled: true, invocationLogs: false },
      issues: { enabled: true },
    },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    env: {
      // 名前だけで紐付けないのは、cf d1 migrations apply --local がローカルでも UUID を必須にするため
      DB: bindings.d1({
        name: "botsunabe",
        id: mode === "production" ? productionD1Id() : LOCAL_D1_ID,
      }),
      // Rate Limiting の期間は 10 秒か 60 秒だけ。IP ごとに数える（キーは呼び出し側で渡す）
      OPEN_POT_LIMITER: bindings.rateLimit({
        namespace: "1001",
        simple: { limit: 10, period: 60 },
      }),
      // 読み出しを鍋を開く回数と分けるのは、招待URLの再取得（タブに戻るたび）が、鍋を開く枠を使い切らないようにするため
      READ_POT_LIMITER: bindings.rateLimit({
        namespace: "1002",
        simple: { limit: 60, period: 60 },
      }),
      // 参加を読み出しと分けるのは、招待URLを開く回数が、参加の枠を使い切らないようにするため。
      // 同じ Wi-Fi の4人が、続けて参加できる値にする
      JOIN_POT_LIMITER: bindings.rateLimit({
        namespace: "1003",
        simple: { limit: 10, period: 60 },
      }),
      // WebSocket の接続を読み出しと分けるのは、自動再接続の繰り返しが、招待URLと鍋の読み出しの枠を使い切らないようにするため
      WS_POT_LIMITER: bindings.rateLimit({
        namespace: "1004",
        simple: { limit: 30, period: 60 },
      }),
      // 札の作成と手札の書き込みを、ほかの枠と分けるのは、手札を何度も入れ替える操作が、鍋を開く・参加の枠を使い切らないようにするため。
      // 100回にするのは、同じ Wi-Fi の4人が7枚ずつ作り（ログインユーザーは、手札置き場への保存と持ち込みの2回を数える）、
      // 編集や入れ替えを数回ずつしても足りるため（56回 + 余裕）
      CARD_LIMITER: bindings.rateLimit({
        namespace: "1005",
        simple: { limit: 100, period: 60 },
      }),
      // 開始と札を引く操作は、1つの鍋で、開始は1回、引くのは1人1ラウンドに1回しか起きない。札の操作の枠と分けるのは、
      // 札の入れ替えの繰り返しが、これらの枠を使い切らないようにするため
      POT_ACTION_LIMITER: bindings.rateLimit({
        namespace: "1006",
        simple: { limit: 30, period: 60 },
      }),
      OPENAI_API_KEY: bindings.secret(),
      // mode で切り替えるのは、.dev.vars.e2e では text の値を上書きできず、E2E の Worker が本物の OpenAI へ届くため
      OPENAI_BASE_URL: bindings.text(
        mode === "e2e" ? E2E_OPENAI_BASE_URL : "https://api.openai.com/v1",
      ),
      ...openAiBindings(mode),
      BETTER_AUTH_SECRET: bindings.secret(),
      BETTER_AUTH_URL: bindings.secret(),
      GITHUB_CLIENT_ID: bindings.secret(),
      GITHUB_CLIENT_SECRET: bindings.secret(),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
    },
    exports: {
      Pot: exports.durableObject({ storage: "sqlite" }),
    },
  },
}));
