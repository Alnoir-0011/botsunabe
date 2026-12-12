import { env, exports } from "cloudflare:workers";
import {
  callback,
  getSession,
  origin,
  type Provider,
  postJson,
  signIn,
  startSignIn,
} from "@test/worker/sign-in.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auth } from "@/worker/auth/auth.ts";

const day = 24 * 60 * 60 * 1000;

async function count(table: "user" | "account" | "session") {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first<{
    count: number;
  }>();
  return row?.count;
}

async function sessionExpiresIn() {
  const row = await env.DB.prepare("SELECT expires_at FROM session").first<{
    expires_at: number;
  }>();
  return ((row?.expires_at ?? 0) - Date.now()) / day;
}

const spyLogs = () =>
  (["log", "warn", "error"] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => undefined),
  );

const logged = (logs: ReturnType<typeof spyLogs>) =>
  logs
    .flatMap((log) => log.mock.calls.flat())
    .map((value) => (value instanceof Error ? value.message : JSON.stringify(value)))
    .join("\n");

beforeEach(async () => {
  await env.DB.exec("DELETE FROM user");
  await env.DB.exec("DELETE FROM verification");
});

describe.each<[Provider, string]>([
  ["github", "https://github.com/login/oauth/authorize"],
  ["google", "https://accounts.google.com/o/oauth2/v2/auth"],
])("%s でのログイン", (provider, authorizeUrl) => {
  it("認可画面へ、/api/ の下のコールバック先を指定して送り出す", async () => {
    const { url } = await startSignIn(provider);

    expect(`${url.origin}${url.pathname}`).toBe(authorizeUrl);
    expect(url.searchParams.get("redirect_uri")).toBe(`${origin}/api/auth/callback/${provider}`);
  });

  it("初回はユーザーを作ってログインし、元の画面へ戻す", async () => {
    const { response, cookie } = await signIn(provider);

    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/");
    expect((await getSession(cookie))?.user.name).toBe("Taro");
    expect(await count("user")).toBe(1);
    expect(await count("account")).toBe(1);
  });

  it("2回目は同じユーザーとしてログインする", async () => {
    const first = await signIn(provider);
    const second = await signIn(provider);

    expect((await getSession(second.cookie))?.user.id).toBe(
      (await getSession(first.cookie))?.user.id,
    );
    expect(await count("user")).toBe(1);
  });
});

describe("表示名", () => {
  it("GitHub で名前が未設定なら、ログイン名を使う", async () => {
    const { cookie } = await signIn("github", { name: null });

    expect((await getSession(cookie))?.user.name).toBe("taro-login");
  });

  it.each<Provider>(["github", "google"])(
    "%s の名前が制約に合わなければ、整えて登録する",
    async (provider) => {
      const { cookie } = await signIn(provider, { name: `  Ta\nro${"a".repeat(30)}  ` });

      expect((await getSession(cookie))?.user.name).toBe(`Taro${"a".repeat(16)}`);
    },
  );

  it("新規ユーザーだけを、指定した別の画面へ送る", async () => {
    const options = { newUserCallbackURL: "/settings?welcome=true" };

    const first = await signIn("github", {}, {}, options);
    const second = await signIn("github", {}, {}, options);

    expect(first.response.headers.get("Location")).toBe("/settings?welcome=true");
    expect(second.response.headers.get("Location")).toBe("/");
  });
});

describe("表示名の変更", () => {
  const updateUser = (body: object, cookie: string, headers: Record<string, string> = {}) =>
    postJson("/api/auth/update-user", body, { Cookie: cookie, ...headers });

  async function users() {
    const { results } = await env.DB.prepare("SELECT name, image FROM user ORDER BY email").all<{
      name: string;
      image: string | null;
    }>();
    return results;
  }

  it("自分の表示名を、前後の空白を除いて変える", async () => {
    const { cookie } = await signIn("github");

    const response = await updateUser({ name: "  没鍋 太郎  " }, cookie);

    expect(response.status).toBe(200);
    expect((await getSession(cookie))?.user.name).toBe("没鍋 太郎");
  });

  it("ほかのユーザーの表示名は変わらない", async () => {
    await signIn("github", { id: "1", name: "Hanako", email: "hanako@example.com" });
    const { cookie } = await signIn("github", { id: "2", email: "taro@example.com" });

    await updateUser({ name: "Jiro" }, cookie);

    expect((await users()).map((user) => user.name)).toEqual(["Hanako", "Jiro"]);
  });

  it("未ログインでは変えられない", async () => {
    await signIn("github");

    const response = await updateUser({ name: "Jiro" }, "");

    expect(response.status).toBe(401);
    expect((await users())[0]?.name).toBe("Taro");
  });

  it("別のオリジンからは変えられない", async () => {
    const { cookie } = await signIn("github");

    const response = await updateUser({ name: "Jiro" }, cookie, {
      Origin: "https://evil.example",
    });

    expect(response.status).toBe(403);
    expect((await users())[0]?.name).toBe("Taro");
  });

  it.each([
    ["空白だけ", { name: "   " }],
    ["改行を含む", { name: "Ji\nro" }],
    ["長すぎる", { name: "a".repeat(21) }],
    ["数値", { name: 1 }],
    ["null", { name: null }],
    ["名前がない", {}],
    ["100万文字", { name: "a".repeat(1_000_000) }],
    ["アイコン画像の指定", { image: "https://evil.example/a.png" }],
    ["名前とアイコン画像の指定", { name: "Jiro", image: "https://evil.example/a.png" }],
    ["ユーザーの指定", { name: "Jiro", id: "other" }],
  ])("%sの変更は拒否し、何も変えない", async (_case, body) => {
    const { cookie } = await signIn("github");

    const response = await updateUser(body, cookie);

    expect(response.status).toBe(400);
    expect(await users()).toEqual([{ name: "Taro", image: null }]);
  });

  it("ほかの経路で名前が書き込まれても、制約に整える", async () => {
    const { cookie } = await signIn("github");
    const { user } = (await getSession(cookie)) ?? { user: undefined };
    const { internalAdapter } = await auth.$context;

    await internalAdapter.updateUser(user?.id ?? "", { name: "  Ji\nro  " });

    expect((await users())[0]?.name).toBe("Jiro");
  });

  it("次にログインしても、GitHub の名前に戻らない", async () => {
    const first = await signIn("github");
    await updateUser({ name: "Jiro" }, first.cookie);

    const second = await signIn("github");

    expect((await getSession(second.cookie))?.user.name).toBe("Jiro");
  });

  it("別の方法のログインが加わっても、その名前にならない", async () => {
    const github = await signIn("github", { id: "100" });
    await updateUser({ name: "Jiro" }, github.cookie);

    const google = await signIn("google", { id: "200", name: "Taro Google" });

    expect((await getSession(google.cookie))?.user.name).toBe("Jiro");
  });
});

describe("同じメールのログイン", () => {
  it("確認済みメールが同じ GitHub と Google は、1人のユーザーになる", async () => {
    const github = await signIn("github", { id: "100" });
    const google = await signIn("google", { id: "200" });

    expect((await getSession(google.cookie))?.user.id).toBe(
      (await getSession(github.cookie))?.user.id,
    );
    expect(await count("account")).toBe(2);
  });

  it("確認されていないメールでは、既存のユーザーに入れない", async () => {
    await signIn("github", { id: "100" });

    const { response, cookie } = await signIn("google", { id: "200", verified: false });

    expect(response.headers.get("Location")).toContain("error=account_not_linked");
    expect(cookie).toBe("");
    expect(await count("account")).toBe(1);
  });

  it("登録済みのメールが未確認なら、確認済みのログインでも入れない", async () => {
    await signIn("github", { id: "100" });
    await env.DB.prepare("UPDATE user SET email_verified = 0").run();

    const { response, cookie } = await signIn("google", { id: "200" });

    expect(response.headers.get("Location")).toContain("error=account_not_linked");
    expect(cookie).toBe("");
    expect(await count("account")).toBe(1);
  });
});

describe("メールが未確認のログイン", () => {
  it.each<Provider>(["github", "google"])(
    "%s の初回は、ユーザーもセッションも作らない",
    async (provider) => {
      const { response, cookie } = await signIn(provider, { verified: false });

      expect(response.headers.get("Location")).toContain("error=");
      expect(cookie).toBe("");
      expect(await count("user")).toBe(0);
      expect(await count("account")).toBe(0);
      expect(await count("session")).toBe(0);
    },
  );
});

describe("state を検証できないコールバック", () => {
  it.each([
    ["state が違う", (_state: string, cookie: string) => ["forged-state", cookie]],
    ["開始したブラウザの Cookie がない", (state: string) => [state, ""]],
  ])("%sと、ユーザーもセッションも作らない", async (_name, tamper) => {
    const started = await startSignIn("github");
    const [state = "", cookie = ""] = tamper(started.state, started.cookie);

    const response = await callback("github", state, cookie);

    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toContain("error=");
    expect(await count("user")).toBe(0);
    expect(await count("session")).toBe(0);
  });

  it("失敗の戻り先を決められないときは、/ ではなく /login へ戻す", async () => {
    const started = await startSignIn("github");

    const response = await callback("github", "forged-state", started.cookie);

    expect(new URL(response.headers.get("Location") ?? "", "http://example.com").pathname).toBe(
      "/login",
    );
  });
});

describe("外部のサイトからの操作", () => {
  it.each(["https://evil.example/", "//evil.example/"])(
    "ログイン後の戻り先に %s を指定できない",
    async (callbackURL) => {
      const response = await postJson("/api/auth/sign-in/social", {
        provider: "github",
        callbackURL,
      });

      expect(response.status).toBe(403);
    },
  );

  it("拒否した戻り先は、ログに出さない", async () => {
    const logs = spyLogs();

    await postJson("/api/auth/sign-in/social", {
      provider: "github",
      callbackURL: "https://secret-marker.example/",
    });

    expect(logged(logs)).toContain("Invalid callbackURL");
    expect(logged(logs)).not.toContain("secret-marker");
    vi.restoreAllMocks();
  });

  it("Google の ID トークンを直接送っても、ログインできない", async () => {
    const response = await postJson("/api/auth/sign-in/social", {
      provider: "google",
      idToken: { token: "header.payload.signature" },
    });

    expect(response.status).toBe(404);
    expect(await count("session")).toBe(0);
  });

  it("ログインの開始で、要求する権限を指定できない", async () => {
    const response = await postJson("/api/auth/sign-in/social", {
      provider: "github",
      callbackURL: "/",
      scopes: ["repo"],
    });

    expect(response.status).toBe(400);
  });

  it("別のオリジンからのログアウトは拒否し、ログインは続く", async () => {
    const { cookie } = await signIn("github");

    const response = await postJson(
      "/api/auth/sign-out",
      {},
      { Cookie: cookie, Origin: "https://evil.example" },
    );

    expect(response.status).toBe(403);
    expect(await getSession(cookie)).not.toBeNull();
  });
});

describe("ログインの有効期限", () => {
  it("Cookie は JavaScript から読めず、7日間有効", async () => {
    const { response } = await signIn("github");

    const sessionCookie = response.headers
      .getSetCookie()
      .find((cookie) => cookie.includes("session_token="));
    expect(sessionCookie).toContain("HttpOnly");
    expect(sessionCookie).toContain("SameSite=Lax");
    expect(sessionCookie).toContain(`Max-Age=${7 * 24 * 60 * 60}`);
    expect(await sessionExpiresIn()).toBeCloseTo(7, 1);
  });

  it("前の更新から1日以上たって使うと、7日後まで延びる", async () => {
    const { cookie } = await signIn("github");
    await env.DB.prepare("UPDATE session SET expires_at = ?")
      .bind(Date.now() + 5 * day)
      .run();

    await getSession(cookie);

    expect(await sessionExpiresIn()).toBeCloseTo(7, 1);
  });
});

describe("ログアウト", () => {
  it("同じ Cookie ではログインできなくなる", async () => {
    const { cookie } = await signIn("github");

    const response = await postJson("/api/auth/sign-out", {}, { Cookie: cookie });

    expect(response.status).toBe(200);
    expect(await getSession(cookie)).toBeNull();
    expect(await count("session")).toBe(0);
  });
});

const storedTokens = () =>
  env.DB.prepare(
    "SELECT access_token, refresh_token, id_token, access_token_expires_at, refresh_token_expires_at FROM account",
  ).first();

const noTokens = {
  access_token: null,
  refresh_token: null,
  id_token: null,
  access_token_expires_at: null,
  refresh_token_expires_at: null,
};

describe("保存する情報", () => {
  it.each<Provider>(["github", "google"])("%s のトークンは保存しない", async (provider) => {
    await signIn(provider);

    expect(await storedTokens()).toEqual(noTokens);
  });

  it.each<Provider>(["github", "google"])(
    "%s の2回目のログインでも、トークンは保存しない",
    async (provider) => {
      await signIn(provider);

      await signIn(provider);

      expect(await storedTokens()).toEqual(noTokens);
    },
  );

  it("利用者の IP は、Cloudflare が付ける cf-connecting-ip から記録する", async () => {
    await signIn("github", {}, { "cf-connecting-ip": "203.0.113.5" });

    const row = await env.DB.prepare("SELECT ip_address FROM session").first();
    expect(row).toEqual({ ip_address: "203.0.113.5" });
  });
});

const closedPaths: [string, string][] = [
  ["GET", "/account-info"],
  ["POST", "/change-email"],
  ["POST", "/change-password"],
  ["POST", "/delete-user"],
  ["GET", "/delete-user/callback"],
  ["GET", "/error"],
  ["POST", "/get-access-token"],
  ["POST", "/link-social"],
  ["GET", "/list-accounts"],
  ["GET", "/list-sessions"],
  ["GET", "/ok"],
  ["POST", "/refresh-token"],
  ["POST", "/request-password-reset"],
  ["POST", "/reset-password"],
  ["POST", "/revoke-other-sessions"],
  ["POST", "/revoke-session"],
  ["POST", "/revoke-sessions"],
  ["POST", "/send-verification-email"],
  ["POST", "/sign-in/email"],
  ["POST", "/sign-up/email"],
  ["POST", "/unlink-account"],
  ["POST", "/update-session"],
  ["GET", "/verify-email"],
  ["POST", "/verify-password"],
];

describe("使わない認証の経路", () => {
  it("閉じていないのは、使う経路と、閉じられない /reset-password/:token だけ", () => {
    const closed = new Set(closedPaths.map(([, path]) => path));

    const open = Object.values(auth.api)
      .map((endpoint) => endpoint.path)
      .filter((path) => path !== undefined && !closed.has(path));

    expect(open.sort()).toEqual([
      "/callback/:id",
      "/get-session",
      "/reset-password/:token",
      "/sign-in/social",
      "/sign-out",
      "/update-user",
    ]);
  });

  it.each(closedPaths)("%s /api/auth%s は 404", async (method, path) => {
    const { cookie } = await signIn("github");

    const response = await exports.default.fetch(`${origin}/api/auth${path}`, {
      method,
      headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
      body: method === "POST" ? "{}" : undefined,
    });

    expect(response.status).toBe(404);
  });
});

describe("認証の経路の応答", () => {
  it("キャッシュさせない", async () => {
    const response = await exports.default.fetch(`${origin}/api/auth/get-session`);

    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("DB の失敗", () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await env.DB.exec("ALTER TABLE verification_off RENAME TO verification");
  });

  it("ログに、クエリのパラメーターを出さない", async () => {
    await env.DB.exec("ALTER TABLE verification RENAME TO verification_off");
    const logs = spyLogs();

    const response = await postJson("/api/auth/sign-in/social", {
      provider: "github",
      callbackURL: "/secret-marker",
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Internal Server Error" });
    expect(logged(logs)).not.toBe("");
    expect(logged(logs)).not.toContain("secret-marker");
  });
});

describe("ログインの途中の DB の失敗", () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await env.DB.prepare("DROP TRIGGER fail_user_insert").run();
  });

  it("ログに、メールを出さない", async () => {
    await env.DB.prepare(
      "CREATE TRIGGER fail_user_insert BEFORE INSERT ON user BEGIN SELECT RAISE(ABORT, 'x'); END",
    ).run();
    const logs = spyLogs();

    await signIn("github", { email: "secret-marker@example.com" });

    expect(await count("user")).toBe(0);
    expect(logged(logs)).toContain('insert into \\"user\\"');
    expect(logged(logs)).not.toContain("secret-marker");
  });
});
