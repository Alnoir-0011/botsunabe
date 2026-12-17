import { test as base } from "@playwright/test";

// IP をテストごとに変えるのは、鍋を開く・参加する・WebSocket の回数制限（1 IP あたり60秒に10〜30回）に、
// ほかのテストが巻き込まれないため。画面が通信するすべての経路に、テストの間ずっと付ける
export const uniqueIp = () =>
  `10.${[1, 2, 3].map(() => Math.floor(Math.random() * 256)).join(".")}`;

export const test = base.extend({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright は、フィクスチャの第1引数を分割代入の形から読み取る
  extraHTTPHeaders: async ({}, use) => {
    await use({ "cf-connecting-ip": uniqueIp() });
  },
});
