import { createMemoryHistory } from "@tanstack/react-router";
import {
  authClient,
  failSessionCheck,
  finishSessionCheckLoggedOut,
  keepSessionPending,
  logInAs,
} from "@test/client/authClient.ts";
import { topHeadingName } from "@test/client/topScreen.ts";
import { logOut } from "@test/client/userMenu.ts";
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

async function renderTop() {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ["/"] }));
  render(<App router={router} />);
  await screen.findByRole("heading", { level: 1, name: topHeadingName });
  return router;
}

const main = () => within(screen.getByRole("main"));

describe("トップ", () => {
  describe("ログインの状態に関わらず出すもの", () => {
    it("未ログインでも /login へ移らず、アプリの紹介を出す", async () => {
      const router = await renderTop();

      expect(router.state.location.pathname).toBe("/");
      expect(
        main().getByText("持ち寄った没ネタを裏向きのまま引き合い、AIがひとつの案に煮込みます。"),
      ).toBeInTheDocument();
      expect(main().getByRole("heading", { level: 2, name: "遊び方" })).toBeInTheDocument();
    });

    it("遊び方を、番号つきの3つのステップで出す", async () => {
      await renderTop();

      const steps = within(main().getByRole("list")).getAllByRole("listitem");

      expect(steps.map((step) => step.textContent)).toEqual([
        "1没ネタを持ち寄る没ネタを札に書いて、鍋に持ち込む",
        "2裏向きのまま引き合う誰の札かは、鍋の中では分からない",
        "3AIが一品に煮込む引かれた札から、ひとつの案ができあがる",
      ]);
    });

    it("鍋のイラストを、読み上げない装飾として出す", async () => {
      await renderTop();

      expect(main().getByAltText("")).toHaveAttribute("src", "/top-illustration.svg");
    });
  });

  describe("未ログイン", () => {
    it("没鍋を開く、ログイン、注記を出し、札と履歴へのリンクは出さない", async () => {
      await renderTop();

      expect(await screen.findByRole("link", { name: "没鍋を開く" })).toHaveAttribute(
        "href",
        "/pots/new",
      );
      expect(screen.getByRole("link", { name: "ログイン" })).toHaveAttribute("href", "/login");
      expect(
        screen.getByText("ログインすると、札を手札置き場に貯めておけます"),
      ).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "札を見る" })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "履歴を見る" })).not.toBeInTheDocument();
    });

    it("利用規約とプライバシーポリシーへのリンクを、固定のバーの中の、ログインの案内の下に出す", async () => {
      await renderTop();
      const note = await screen.findByText("ログインすると、札を手札置き場に貯めておけます");

      const links = screen.getByRole("navigation", { name: "規約とポリシー" });

      expect(note.closest(".fixed")).toContainElement(links);
      expect(note.compareDocumentPosition(links) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(links).getByRole("link", { name: "利用規約" })).toHaveAttribute(
        "href",
        "/terms",
      );
      expect(within(links).getByRole("link", { name: "プライバシーポリシー" })).toHaveAttribute(
        "href",
        "/privacy",
      );
    });

    it("コピーライト表記を、プライバシーポリシーのリンクの右に、同じ行で出す", async () => {
      await renderTop();
      const copyright = await screen.findByText("© botsunabe");

      const links = screen.getByRole("navigation", { name: "規約とポリシー" });

      expect(copyright.parentElement).toContainElement(links);
      expect(
        links.compareDocumentPosition(copyright) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });
  });

  describe("ログイン中", () => {
    it("没鍋を開く、札を見る、履歴を見るを出し、ログインと注記は出さない", async () => {
      logInAs("Taro");
      await renderTop();

      expect(await screen.findByRole("link", { name: "没鍋を開く" })).toHaveAttribute(
        "href",
        "/pots/new",
      );
      expect(screen.getByRole("link", { name: "札を見る" })).toHaveAttribute("href", "/cards");
      expect(screen.getByRole("link", { name: "履歴を見る" })).toHaveAttribute("href", "/history");
      expect(screen.queryByRole("link", { name: "ログイン" })).not.toBeInTheDocument();
      expect(
        screen.queryByText("ログインすると、札を手札置き場に貯めておけます"),
      ).not.toBeInTheDocument();
    });

    describe("トップでログアウトしたとき", () => {
      afterEach(() => {
        vi.restoreAllMocks();
      });

      it("トップにとどまり、未ログインのボタンに切り替わる", async () => {
        vi.spyOn(window, "confirm").mockReturnValue(true);
        logInAs("Taro");
        authClient.signOut.mockImplementation(async () => {
          finishSessionCheckLoggedOut();
          return { error: null };
        });
        const router = await renderTop();
        await screen.findByRole("link", { name: "札を見る" });

        await logOut();

        expect(await screen.findByRole("link", { name: "ログイン" })).toHaveAttribute(
          "href",
          "/login",
        );
        expect(screen.queryByRole("link", { name: "札を見る" })).not.toBeInTheDocument();
        expect(router.state.location.pathname).toBe("/");
      });
    });
  });

  describe("ログイン状態の確認", () => {
    it("確認中は、没鍋を開くを出し、副次のボタンの代わりに読み込み中と伝え、紹介は出したままにする", async () => {
      keepSessionPending();
      await renderTop();

      expect(screen.getByRole("status")).toHaveTextContent("読み込み中…");
      expect(screen.getByRole("link", { name: "没鍋を開く" })).toHaveAttribute("href", "/pots/new");
      expect(screen.queryByRole("link", { name: "札を見る" })).not.toBeInTheDocument();
      expect(main().getByRole("heading", { level: 2, name: "遊び方" })).toBeInTheDocument();
    });

    it("確認に失敗したら、未ログインにせず再試行を出し、没鍋を開くは出したままにする", async () => {
      failSessionCheck();
      await renderTop();

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "ログイン状態を確認できませんでした。",
      );
      expect(screen.getByRole("button", { name: "もう一度確認する" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "没鍋を開く" })).toHaveAttribute("href", "/pots/new");
      expect(screen.queryByRole("link", { name: "ログイン" })).not.toBeInTheDocument();
      expect(main().getByRole("heading", { level: 2, name: "遊び方" })).toBeInTheDocument();
    });
  });
});
