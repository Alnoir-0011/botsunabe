import type { Page } from "@playwright/test";

// 本物のログインを経由しないのは、OAuth の認可画面へ通信せずに、ログイン中の画面を作るため
export async function stubLoggedInSession(page: Page) {
  const now = new Date().toISOString();
  await page.route(/\/api\/auth\/get-session/, (route) =>
    route.fulfill({
      json: {
        session: {
          id: "e2e-session-id",
          token: "e2e-session-token",
          userId: "e2e-user-id",
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          createdAt: now,
          updatedAt: now,
          ipAddress: null,
          userAgent: null,
        },
        user: {
          id: "e2e-user-id",
          name: "Taro",
          email: "e2e-user@example.com",
          emailVerified: true,
          image: null,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
}

export async function stubSessionCheckFailure(page: Page) {
  await page.route(/\/api\/auth\/get-session/, (route) =>
    route.fulfill({ status: 500, json: { error: "Internal Server Error" } }),
  );
}
