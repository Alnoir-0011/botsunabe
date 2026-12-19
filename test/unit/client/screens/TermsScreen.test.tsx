import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

async function renderTerms() {
  render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ["/terms"] }))} />);
  await screen.findByRole("heading", { level: 1, name: "利用規約" });
  return within(screen.getByRole("main"));
}

describe("利用規約", () => {
  it("第1条から第17条までを、順に出す", async () => {
    const main = await renderTerms();

    const articles = main
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent);

    expect(articles).toEqual([
      "第1条（適用）",
      "第2条（本サービスの内容）",
      "第3条（ログインとゲスト）",
      "第4条（アカウントと招待URLの管理）",
      "第5条（札と一品の取扱い）",
      "第6条（AIの出力）",
      "第7条（禁止事項）",
      "第8条（本サービスの提供の停止等）",
      "第9条（利用制限および登録抹消）",
      "第10条（退会とデータの削除）",
      "第11条（保証の否認および免責事項）",
      "第12条（サービス内容の変更等）",
      "第13条（利用規約の変更）",
      "第14条（個人情報の取扱い）",
      "第15条（通知または連絡）",
      "第16条（権利義務の譲渡の禁止）",
      "第17条（準拠法・裁判管轄）",
    ]);
  });

  it("運営者の名前と、制定日を出す", async () => {
    const main = await renderTerms();

    expect(main.getByText(/Alnoir（以下「運営者」といいます。）/)).toBeInTheDocument();
    expect(main.getByText("制定日: 2026年12月19日")).toBeInTheDocument();
  });

  it("ログインする、鍋を開く、鍋に参加する操作で、同意したものとみなす旨を定める", async () => {
    const main = await renderTerms();

    expect(
      main.getByText(
        /ログインする、鍋を開く、または鍋に参加する操作をした時点で、本規約に同意したものとみなします/,
      ),
    ).toBeInTheDocument();
  });

  it("札の内容が OpenAI に送信されることと、一品の権利を主張しないことを定める", async () => {
    const main = await renderTerms();

    expect(
      main.getByText(/外部のAIサービス（OpenAI）に送信されることに同意します/),
    ).toBeInTheDocument();
    expect(main.getByText(/運営者は、一品について、権利を主張しません/)).toBeInTheDocument();
  });

  it("紛争の管轄を、東京地方裁判所と定める", async () => {
    const main = await renderTerms();

    expect(
      main.getByText(/東京地方裁判所を、第一審の専属的合意管轄裁判所とします/),
    ).toBeInTheDocument();
  });

  it("退会の請求先と通知の連絡先に、お問い合わせ窓口のメールアドレスを出し、プライバシーポリシーの窓口へリンクする", async () => {
    const main = await renderTerms();

    const mails = main.getAllByRole("link", { name: "botsunabe@gmail.com" });

    expect(mails).toHaveLength(2);
    expect(
      main.getByRole("link", { name: "プライバシーポリシーに定めるお問い合わせ窓口" }),
    ).toHaveAttribute("href", "/privacy#inquiry");
  });

  it("ゲストの情報は、退会の手続きが要らないと定める", async () => {
    const main = await renderTerms();

    expect(main.getByText(/退会の手続きは必要ありません/)).toBeInTheDocument();
  });

  it("トップへ戻るリンクを出す", async () => {
    const main = await renderTerms();

    expect(main.getByRole("link", { name: "トップへ戻る" })).toHaveAttribute("href", "/");
  });

  it("入力待ちの記述が残っていない", async () => {
    const main = await renderTerms();

    expect(main.queryByText(/【要入力】|準備中|＿＿/)).not.toBeInTheDocument();
  });
});
