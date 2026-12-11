import { env } from "cloudflare:workers";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/schema.ts";

const day = 24 * 60 * 60;

// 生成されたスキーマに手で足さないのは、CLI で生成し直すと消えるため
const uniqueProviderAccount = {
  id: "unique-provider-account",
  schema: {
    account: {
      fields: {},
      indexes: [{ fields: ["providerId", "accountId"], unique: true }],
    },
  },
} satisfies BetterAuthPlugin;

// 使う経路だけを列挙する指定が better-auth にないので、使わない経路を閉じる。
// better-auth を上げるときは、経路が増えていないかを確かめる
const unusedPaths = [
  "/account-info",
  "/change-email",
  "/change-password",
  "/delete-user",
  "/delete-user/callback",
  "/error",
  "/get-access-token",
  "/link-social",
  "/list-accounts",
  "/list-sessions",
  "/ok",
  "/refresh-token",
  "/request-password-reset",
  "/reset-password",
  "/revoke-other-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/send-verification-email",
  "/sign-in/email",
  "/sign-up/email",
  "/unlink-account",
  "/update-session",
  "/update-user",
  "/verify-email",
  "/verify-password",
];

export const auth = betterAuth({
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  database: drizzleAdapter(drizzle(env.DB), { provider: "sqlite", schema }),
  socialProviders: {
    github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET },
    google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET },
  },
  session: { expiresIn: 30 * day },
  account: { encryptOAuthTokens: true },
  advanced: {
    // 既定に任せないのは、テストの環境では検査が省かれ、本番と違う動きになるため
    disableOriginCheck: false,
    disableCSRFCheck: false,
    ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
  },
  disabledPaths: unusedPaths,
  onAPIError: {
    errorURL: "/",
    // better-auth に処理させないのは、内部のルーターがエラーの全体（クエリのパラメーターを含む）を
    // ログに出すため。想定外のエラーは Hono の handleError まで投げる
    throw: true,
  },
  logger: {
    // 引数を出さないのは、DB のエラーなどが渡され、メールやトークンが入りうるため
    log: (level, message) => {
      const text = typeof message === "string" ? message : "(内容は伏せています)";
      console[level === "debug" || level === "info" ? "log" : level](`[better-auth] ${text}`);
    },
  },
  telemetry: { enabled: false },
  plugins: [uniqueProviderAccount],
});
