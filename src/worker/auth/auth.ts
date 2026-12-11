import { env } from "cloudflare:workers";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/schema.ts";
import { toLogEntry } from "../error-handler.ts";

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

// このアプリは GitHub や Google の API を呼ばないので、漏れて困るトークンを持たない
const noTokens = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

export const auth = betterAuth({
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  database: drizzleAdapter(drizzle(env.DB), { provider: "sqlite", schema }),
  socialProviders: {
    github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET },
    google: {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      disableIdTokenSignIn: true,
    },
  },
  session: { expiresIn: 30 * day },
  // トークンは保存しないが指定を残すのは、フックを通らない書き込みがあっても平文にしないため
  account: { encryptOAuthTokens: true },
  databaseHooks: {
    // 未確認のメールで作らせないのは、そのアドレスの持ち主が後からログインできなくなるため
    user: { create: { before: async (user) => user.emailVerified } },
    account: {
      create: { before: async () => ({ data: noTokens }) },
      update: { before: async () => ({ data: noTokens }) },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-in/social" && ctx.body?.scopes) {
        throw new APIError("BAD_REQUEST");
      }
    }),
  },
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
    // 引数をそのまま出さないのは、DB のエラーなどが渡され、メールやトークンが入りうるため。
    // メッセージも全文を出さないのは、better-auth が送られた URL などをコロンの後に埋め込むため
    log: (level, message, ...args) => {
      const text = typeof message === "string" ? message.split(":")[0] : "(内容は伏せています)";
      const errors = [message, ...args].filter((value) => value instanceof Error).map(toLogEntry);
      const method = level === "debug" || level === "info" ? "log" : level;
      console[method](`[better-auth] ${text}`, ...errors);
    },
  },
  telemetry: { enabled: false },
  plugins: [uniqueProviderAccount],
});
