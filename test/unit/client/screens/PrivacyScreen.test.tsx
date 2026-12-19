import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

async function renderPrivacy() {
  render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ["/privacy"] }))} />);
  await screen.findByRole("heading", { level: 1, name: "プライバシーポリシー" });
  return within(screen.getByRole("main"));
}

describe("プライバシーポリシー", () => {
  it("第1条から第14条までを、順に出す", async () => {
    const main = await renderPrivacy();

    const articles = main
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent);

    expect(articles).toEqual([
      "第1条（個人情報）",
      "第2条（取得する情報と取得方法）",
      "第3条（個人情報を収集・利用する目的）",
      "第4条（利用目的の変更）",
      "第5条（個人情報の第三者提供）",
      "第6条（外部のサービスへの情報の送信）",
      "第7条（Cookieなどの利用）",
      "第8条（情報の保存期間）",
      "第9条（安全管理）",
      "第10条（個人情報の開示）",
      "第11条（個人情報の訂正および削除）",
      "第12条（個人情報の利用停止等）",
      "第13条（プライバシーポリシーの変更）",
      "第14条（お問い合わせ窓口）",
    ]);
  });

  it("情報を送る外部のサービスを、送信先ごとに出す", async () => {
    const main = await renderPrivacy();

    const destinations = main
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);

    expect(destinations).toEqual([
      "OpenAI（AIによる一品の作成と、内容の検査）",
      "Cloudflare（本サービスの提供基盤）",
      "Google（Google アナリティクス）",
      "GitHub・Google（ログイン）",
    ]);
  });

  it("OpenAI には、名前、メールアドレス、ユーザーID、鍋の識別子を送らないと書く", async () => {
    const main = await renderPrivacy();

    expect(
      main.getByText(/ユーザーの名前、メールアドレス、ユーザーID、鍋の識別子は、送信しません/),
    ).toBeInTheDocument();
  });

  it("Google アナリティクスには、札の内容、名前、メールアドレスを送らないと書き、Cookie の名前を示す", async () => {
    const main = await renderPrivacy();

    expect(
      main.getByText(/札の内容、ニックネーム、表示名、メールアドレスは、送信しません/),
    ).toBeInTheDocument();
    expect(main.getByText(/「_ga」と、「_ga_」で始まる名前/)).toBeInTheDocument();
  });

  it("開始されない鍋の削除までの時間を、30分と書く", async () => {
    const main = await renderPrivacy();

    expect(main.getByText(/開始されない鍋は、作成から30分で/)).toBeInTheDocument();
  });

  it("お問い合わせ窓口に、運営者の名前と、メールアドレスのリンクを出す", async () => {
    const main = await renderPrivacy();

    expect(main.getByRole("link", { name: "botsunabe@gmail.com" })).toHaveAttribute(
      "href",
      "mailto:botsunabe@gmail.com",
    );
    expect(main.getByText("Alnoir", { selector: "dd" })).toBeInTheDocument();
  });

  it("外部のサイトへのリンクは、別のタブで、遷移元の情報を渡さずに開く", async () => {
    const main = await renderPrivacy();

    const external = main
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href")?.startsWith("https://"));

    expect(external.length).toBeGreaterThanOrEqual(3);
    for (const link of external) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("ログイン状態の Cookie は、7日間で、使い続けている間は延びると書く", async () => {
    const main = await renderPrivacy();

    expect(
      main.getByText(/有効期間は7日間です。本サービスを使い続けている間は、延びます。/),
    ).toBeInTheDocument();
  });

  it("外部のサービスごとに、事業者の所在国を書く", async () => {
    const main = await renderPrivacy();

    expect(main.getAllByText("事業者の所在国")).toHaveLength(4);
    expect(main.getAllByText("アメリカ合衆国")).toHaveLength(4);
  });

  it("外部の事業者に残る通信の記録は、ゲストでも同じで、運営者が保存期間を定められないと書く", async () => {
    const main = await renderPrivacy();

    expect(main.getByText(/ゲストとして利用した場合も同じです/)).toBeInTheDocument();
  });

  it("トップへ戻るリンクを出す", async () => {
    const main = await renderPrivacy();

    expect(main.getByRole("link", { name: "トップへ戻る" })).toHaveAttribute("href", "/");
  });

  it("入力待ちの記述が残っていない", async () => {
    const main = await renderPrivacy();

    expect(main.queryByText(/【要入力】|準備中|＿＿/)).not.toBeInTheDocument();
  });
});
