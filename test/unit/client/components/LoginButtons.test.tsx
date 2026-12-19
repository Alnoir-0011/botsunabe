import { authClient } from "@test/client/authClient.ts";
import { findToast, toastRegion } from "@test/client/toast.ts";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LoginButtons } from "@/client/components/LoginButtons.tsx";
import { Toaster } from "@/client/components/Toaster.tsx";

describe("LoginButtons", () => {
  it.each([
    ["GitHub でログイン", "github"],
    ["Google でログイン", "google"],
  ])("「%s」は、成功の戻り先にだけ目印を付けて、指定した画面へ戻す", (name, provider) => {
    render(<LoginButtons returnTo="/join/example" />);

    fireEvent.click(screen.getByRole("button", { name }));

    expect(authClient.signIn.social).toHaveBeenCalledWith({
      provider,
      callbackURL: "/join/example?login=success",
      errorCallbackURL: "/login?returnTo=%2Fjoin%2Fexample",
      newUserCallbackURL: "/settings?welcome=true&returnTo=%2Fjoin%2Fexample&login=success",
    });
  });

  it("skipWelcome のときは、新規ユーザーも設定画面を経由せず、戻り先へ直接戻す", () => {
    render(<LoginButtons returnTo="/pots/example/register" skipWelcome />);

    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    expect(authClient.signIn.social).toHaveBeenCalledWith({
      provider: "github",
      callbackURL: "/pots/example/register?login=success",
      errorCallbackURL: "/login?returnTo=%2Fpots%2Fexample%2Fregister",
      newUserCallbackURL: "/pots/example/register?login=success",
    });
  });

  it("戻り先にすでに検索パラメーターがあるときは、「&」でつないでログイン成功の目印を付ける", () => {
    render(<LoginButtons returnTo="/a?b=1" />);

    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    expect(authClient.signIn.social).toHaveBeenCalledWith({
      provider: "github",
      callbackURL: "/a?b=1&login=success",
      errorCallbackURL: "/login?returnTo=%2Fa%3Fb%3D1",
      newUserCallbackURL: "/settings?welcome=true&returnTo=%2Fa%3Fb%3D1&login=success",
    });
  });

  it("戻り先が「/」のときは、失敗の戻り先に returnTo を付けず、/login にする", () => {
    render(<LoginButtons returnTo="/" />);

    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    expect(authClient.signIn.social).toHaveBeenCalledWith({
      provider: "github",
      callbackURL: "/?login=success",
      errorCallbackURL: "/login",
      newUserCallbackURL: "/settings?welcome=true&login=success",
    });
  });

  it.each([
    ["/a#x", "/a?login=success#x", "/login?returnTo=%2Fa%23x", "%2Fa%23x"],
    ["/a?b=1#x", "/a?b=1&login=success#x", "/login?returnTo=%2Fa%3Fb%3D1%23x", "%2Fa%3Fb%3D1%23x"],
  ])(
    "戻り先「%s」にフラグメントがあるときは、ログイン成功の目印をフラグメントの前に付ける",
    (returnTo, callbackURL, errorCallbackURL, encodedReturnTo) => {
      render(<LoginButtons returnTo={returnTo} />);

      fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

      expect(authClient.signIn.social).toHaveBeenCalledWith({
        provider: "github",
        callbackURL,
        errorCallbackURL,
        newUserCallbackURL: `/settings?welcome=true&returnTo=${encodedReturnTo}&login=success`,
      });
    },
  );

  it("戻り先が「/」でないときは、新規ユーザーが設定画面のあとに戻れるよう、戻り先を渡す", () => {
    render(<LoginButtons returnTo="/join/abc" />);

    fireEvent.click(screen.getByRole("button", { name: "Google でログイン" }));

    expect(authClient.signIn.social).toHaveBeenCalledWith(
      expect.objectContaining({
        newUserCallbackURL: "/settings?welcome=true&returnTo=%2Fjoin%2Fabc&login=success",
      }),
    );
  });

  const logos = (name: string) =>
    Array.from(screen.getByRole("button", { name }).querySelectorAll("img"), (image) =>
      image.getAttribute("src"),
    );

  it.each([
    ["GitHub", "/github-mark.svg"],
    ["Google", "/google-g.png"],
  ])("%s のボタンには、移動中もそのロゴを出す", (provider, src) => {
    render(<LoginButtons returnTo="/" />);
    expect(logos(`${provider} でログイン`)).toEqual([src]);

    fireEvent.click(screen.getByRole("button", { name: `${provider} でログイン` }));

    expect(logos(`${provider} でログイン中`)).toEqual([src]);
  });

  describe("ログインを始められなかったとき", () => {
    const failedMessage = "ログインできませんでした。もう一度お試しください。";

    const failures: [string, () => unknown][] = [
      [
        "サーバーが拒否した",
        () => authClient.signIn.social.mockResolvedValue({ error: { status: 500 } }),
      ],
      [
        "通信できない",
        () => authClient.signIn.social.mockRejectedValue(new TypeError("Failed to fetch")),
      ],
    ];

    function renderWithToaster() {
      return render(
        <>
          <LoginButtons returnTo="/" />
          <Toaster />
        </>,
      );
    }

    const githubButton = () => screen.getByRole("button", { name: "GitHub でログイン" });

    async function failToLogIn() {
      const view = renderWithToaster();
      fireEvent.click(githubButton());
      await findToast(failedMessage);
      return view;
    }

    it.each(failures)("%sときは、失敗をトーストで伝える", async (_case, fail) => {
      fail();

      await failToLogIn();

      expect(within(toastRegion()).getByText(failedMessage)).toBeInTheDocument();
    });

    it.each(failures)(
      "%sときのトーストは、エラーなので alert を1つだけ出す",
      async (_case, fail) => {
        fail();

        await failToLogIn();

        expect(screen.getAllByRole("alert")).toHaveLength(1);
      },
    );

    it.each(failures)("%sときは、ボタンの近くに失敗の文を出さない", async (_case, fail) => {
      fail();

      const { container } = await failToLogIn();

      expect(within(container).queryByText(/ログインできませんでした/)).not.toBeInTheDocument();
      expect(within(container).queryByRole("alert")).not.toBeInTheDocument();
    });

    it.each(failures)("%sときは、どのボタンも押せる状態に戻す", async (_case, fail) => {
      fail();

      await failToLogIn();

      expect(githubButton()).toBeEnabled();
      expect(screen.getByRole("button", { name: "Google でログイン" })).toBeEnabled();
    });

    it.each(failures)(
      "%sときに、もう一度押してまた失敗しても、トーストは1つのまま",
      async (_case, fail) => {
        fail();
        await failToLogIn();
        await waitFor(() => expect(githubButton()).toBeEnabled());

        fireEvent.click(githubButton());
        await waitFor(() => expect(authClient.signIn.social).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(githubButton()).toBeEnabled());

        expect(within(toastRegion()).getAllByText(failedMessage)).toHaveLength(1);
      },
    );
  });

  it("認可画面へ移るまで、移動中と伝え、どのボタンも押せなくする", () => {
    render(<LoginButtons returnTo="/" />);

    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    expect(screen.getByRole("button", { name: "GitHub でログイン中" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Google でログイン" })).toBeDisabled();
  });

  it("ブラウザの「戻る」で画面が復元されたら、ボタンを押せる状態に戻す", () => {
    render(<LoginButtons returnTo="/" />);
    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    const restored = new Event("pageshow");
    Object.defineProperty(restored, "persisted", { value: true });
    fireEvent(window, restored);

    expect(screen.getByRole("button", { name: "GitHub でログイン" })).toBeEnabled();
  });
});

describe("LoginButtons の規約への案内", () => {
  it("ログインすると、利用規約とプライバシーポリシーに同意したものとみなす旨を出す", () => {
    render(<LoginButtons returnTo="/" />);

    expect(screen.getByText(/ログインすると、/).closest("p")).toHaveTextContent(
      "ログインすると、利用規約とプライバシーポリシーに同意したものとみなします。",
    );
  });

  it("利用規約とプライバシーポリシーへのリンクを、別のタブで開く形で出す", () => {
    render(<LoginButtons returnTo="/" />);

    const terms = screen.getByRole("link", { name: "利用規約" });
    const privacy = screen.getByRole("link", { name: "プライバシーポリシー" });

    expect(terms).toHaveAttribute("href", "/terms");
    expect(privacy).toHaveAttribute("href", "/privacy");
    expect(terms).toHaveAttribute("target", "_blank");
    expect(privacy).toHaveAttribute("target", "_blank");
  });
});
