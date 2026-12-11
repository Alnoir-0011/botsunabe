import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

const insertUser = (id: string) =>
  env.DB.prepare("INSERT INTO user (id, name, email) VALUES (?, 'テスト', ?)")
    .bind(id, `${id}@example.com`)
    .run();

const insertAccount = (id: string, userId: string, providerId: string, accountId: string) =>
  env.DB.prepare(
    "INSERT INTO account (id, user_id, provider_id, account_id, updated_at) VALUES (?, ?, ?, ?, 0)",
  )
    .bind(id, userId, providerId, accountId)
    .run();

describe("アカウント", () => {
  beforeEach(async () => {
    await env.DB.exec("DELETE FROM user");
    await insertUser("user-1");
    await insertUser("user-2");
    await insertAccount("account-1", "user-1", "github", "100");
  });

  it("ログイン方式と外部アカウントIDの組は重複しない", async () => {
    await expect(insertAccount("account-2", "user-2", "github", "100")).rejects.toThrow(/UNIQUE/);
  });

  it("ログイン方式が違えば、同じ外部アカウントIDを登録できる", async () => {
    await expect(insertAccount("account-2", "user-2", "google", "100")).resolves.toBeDefined();
  });
});
