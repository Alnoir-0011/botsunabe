import { createMemoryHistory } from "@tanstack/react-router";
import { logInAs } from "@test/client/authClient.ts";
import { topHeadingName } from "@test/client/topScreen.ts";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

function renderAt(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
}

describe("App", () => {
  beforeEach(() => {
    logInAs("Taro");
  });

  it.each([
    ["/", topHeadingName],
    ["/cards", "手札置き場"],
    ["/pots/new", "没鍋を開く"],
    ["/join/example-token", "参加"],
    ["/pots/example", "待合"],
    ["/pots/example/register", "登録の案内"],
    ["/history", "履歴"],
    ["/history/example", "鍋の記録"],
  ])("%s では「%s」の画面を表示する", async (path, title) => {
    renderAt(path);

    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
  });

  it.each(["/unknown", "/join", "/pots/example/unknown", "/history/example/unknown"])(
    "定義していない %s では「ページがありません」を表示する",
    async (path) => {
      renderAt(path);

      expect(
        await screen.findByRole("heading", { level: 1, name: "ページがありません" }),
      ).toBeInTheDocument();
    },
  );

  it.each(["/pots/..%2Fhistory", "/pots/a.b/register", "/join/a%2Fb", "/history/a%3Fb"])(
    "ID に使えない文字を含む %s では「ページがありません」を表示する",
    async (path) => {
      renderAt(path);

      expect(
        await screen.findByRole("heading", { level: 1, name: "ページがありません" }),
      ).toBeInTheDocument();
    },
  );

  it.each(["/", "/pots/example", "/history", "/unknown"])(
    "%s にアプリ名を表示する",
    async (path) => {
      renderAt(path);

      expect(await screen.findByRole("banner")).toHaveTextContent("没鍋");
    },
  );
});
