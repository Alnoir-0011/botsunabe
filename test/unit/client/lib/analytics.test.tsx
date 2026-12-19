import { createMemoryHistory } from "@tanstack/react-router";
import { logInAs } from "@test/client/authClient.ts";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/client/App.tsx";
import { initAnalytics, toReferrer, toRoutePath } from "@/client/lib/analytics.ts";
import { createAppRouter } from "@/client/router.ts";

vi.mock("@/client/screens/JoinScreen.tsx", () => ({ JoinScreen: () => <p>参加の画面</p> }));
vi.mock("@/client/screens/PotRecordScreen.tsx", () => ({
  PotRecordScreen: () => <p>鍋の記録の画面</p>,
}));

const measurementId = "G-TEST123";

function commands() {
  return (window.dataLayer ?? []).map((entry) => Array.from(entry as ArrayLike<unknown>));
}

function pageViews() {
  const sent: { location: unknown; referrer: unknown; title: unknown }[] = [];
  let parameters: Record<string, unknown> = {};
  for (const [command, name, value] of commands()) {
    if (command === "set") {
      parameters = { ...parameters, ...(name as Record<string, unknown>) };
    }
    if (command === "event" && name === "page_view") {
      sent.push({
        location: parameters.page_location,
        referrer: parameters.page_referrer,
        title: parameters.page_title,
      });
    }
    void value;
  }
  return sent;
}

let stop = () => {};

afterEach(() => {
  stop();
  stop = () => {};
});

function start(path: string, options: { id?: string } = { id: measurementId }) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  stop = initAnalytics(router, options.id);
  render(<App router={router} />);
  return router;
}

describe("経路の型への置き換え", () => {
  it.each([
    ["/", "/"],
    ["/login", "/login"],
    ["/join/$inviteToken", "/join/:inviteToken"],
    ["/pots/$potId/", "/pots/:potId"],
    ["/pots/$potId/register", "/pots/:potId/register"],
    ["/history/", "/history"],
    ["/history/$recordId", "/history/:recordId"],
  ])("%s は %s にする", (fullPath, expected) => {
    expect(toRoutePath(fullPath)).toBe(expected);
  });
});

describe("遷移元の URL の置き換え", () => {
  it("同じオリジンの遷移元は、送らない", () => {
    expect(
      toReferrer("https://botsunabe.example.com/join/secret", "https://botsunabe.example.com"),
    ).toBe("");
  });

  it("外部のサイトの遷移元は、パスと検索パラメーターを除いて、オリジンだけを送る", () => {
    expect(toReferrer("https://example.org/a/b?token=1", "https://botsunabe.example.com")).toBe(
      "https://example.org/",
    );
  });

  it("遷移元がない、または URL でないときは、空にする", () => {
    expect(toReferrer("", "https://botsunabe.example.com")).toBe("");
    expect(toReferrer("not a url", "https://botsunabe.example.com")).toBe("");
  });
});

describe("Google アナリティクス", () => {
  describe("測定 ID が未設定のとき", () => {
    it.each([undefined, ""])("ID が %j なら、スクリプトも dataLayer も作らない", async (id) => {
      start("/terms", { id });
      await screen.findByRole("heading", { level: 1, name: "利用規約" });

      expect(document.querySelector("script[src*='googletagmanager']")).toBeNull();
      expect(window.dataLayer).toBeUndefined();
      expect(window.gtag).toBeUndefined();
    });
  });

  describe("測定 ID があるとき", () => {
    it("Google のスクリプトを、測定 ID つきで1つだけ読み込む", async () => {
      start("/terms");
      await screen.findByRole("heading", { level: 1, name: "利用規約" });

      const scripts = document.querySelectorAll("script[src*='googletagmanager']");
      expect(scripts).toHaveLength(1);
      expect(scripts[0]?.getAttribute("src")).toBe(
        `https://www.googletagmanager.com/gtag/js?id=${measurementId}`,
      );
    });

    it("自動のページビューと、広告向けの機能を止めて設定する", async () => {
      start("/terms");
      await screen.findByRole("heading", { level: 1, name: "利用規約" });

      expect(commands()).toContainEqual([
        "config",
        measurementId,
        {
          send_page_view: false,
          allow_google_signals: false,
          allow_ad_personalization_signals: false,
        },
      ]);
    });

    it("最初に開いた画面のページビューを、経路の型で1回送る", async () => {
      start("/terms");
      await screen.findByRole("heading", { level: 1, name: "利用規約" });

      await waitFor(() => expect(pageViews()).toHaveLength(1));
      expect(pageViews()[0]).toMatchObject({
        location: `${window.location.origin}/terms`,
        title: "利用規約 - 没鍋",
      });
    });

    it("招待トークン、検索パラメーター、ハッシュを、送る内容に含めない", async () => {
      start("/join/secret-invite-token?error=x#fragment");
      await screen.findByText("参加の画面");

      await waitFor(() => expect(pageViews()).toHaveLength(1));
      expect(pageViews()[0]?.location).toBe(`${window.location.origin}/join/:inviteToken`);
      expect(JSON.stringify(commands())).not.toContain("secret-invite-token");
    });

    it("ログインが要る画面の ID も、送る内容に含めない", async () => {
      logInAs("Taro");
      start("/history/secret-record-id");
      await screen.findByText("鍋の記録の画面");

      await waitFor(() => expect(pageViews()).toHaveLength(1));
      expect(pageViews()[0]?.location).toBe(`${window.location.origin}/history/:recordId`);
      expect(JSON.stringify(commands())).not.toContain("secret-record-id");
    });

    it("画面を移ると、移った先のページビューを送り、遷移元は前の画面の型にする", async () => {
      const router = start("/terms");
      await screen.findByRole("heading", { level: 1, name: "利用規約" });
      await waitFor(() => expect(pageViews()).toHaveLength(1));

      await router.navigate({ to: "/privacy" });

      await waitFor(() => expect(pageViews()).toHaveLength(2));
      expect(pageViews()[1]).toEqual({
        location: `${window.location.origin}/privacy`,
        referrer: `${window.location.origin}/terms`,
        title: "プライバシーポリシー - 没鍋",
      });
    });

    it("同じ画面で検索パラメーターやハッシュだけが変わっても、ページビューを増やさない", async () => {
      const router = start("/login");
      await screen.findByRole("heading", { level: 1, name: "ログイン" });
      await waitFor(() => expect(pageViews()).toHaveLength(1));

      await router.navigate({ to: "/login", search: { returnTo: "/cards" } });
      await router.navigate({ to: "/login", hash: "x" });

      expect(pageViews()).toHaveLength(1);
    });

    it("存在しない URL は、入力された値を送らず、/not-found として送る", async () => {
      start("/unknown/secret-value");
      await screen.findByRole("heading", { level: 1, name: "ページがありません" });

      await waitFor(() => expect(pageViews()).toHaveLength(1));
      expect(pageViews()[0]?.location).toBe(`${window.location.origin}/not-found`);
      expect(JSON.stringify(commands())).not.toContain("secret-value");
    });

    it("止めたあとは、スクリプトと dataLayer を片付け、遷移を送らない", async () => {
      const router = start("/terms");
      await screen.findByRole("heading", { level: 1, name: "利用規約" });

      stop();
      await router.navigate({ to: "/privacy" });

      expect(document.querySelector("script[src*='googletagmanager']")).toBeNull();
      expect(window.dataLayer).toBeUndefined();
    });
  });
});
