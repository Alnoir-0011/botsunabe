import { authClient } from "@test/client/authClient.ts";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LoginButtons } from "@/client/components/LoginButtons.tsx";

describe("LoginButtons", () => {
  it.each([
    ["GitHub でログイン", "github"],
    ["Google でログイン", "google"],
  ])("「%s」は、成功しても失敗しても指定した画面へ戻す", (name, provider) => {
    render(<LoginButtons returnTo="/join/example" />);

    fireEvent.click(screen.getByRole("button", { name }));

    expect(authClient.signIn.social).toHaveBeenCalledWith({
      provider,
      callbackURL: "/join/example",
      errorCallbackURL: "/join/example",
      newUserCallbackURL: "/settings?welcome=true",
    });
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

  it("ログインを始められなければ、そのことを伝える", async () => {
    authClient.signIn.social.mockResolvedValue({ error: { status: 500 } });
    render(<LoginButtons returnTo="/" />);

    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("ログインできませんでした");
    expect(screen.getByRole("button", { name: "GitHub でログイン" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Google でログイン" })).toBeEnabled();
  });

  it("認可画面へ移るまで、移動中と伝え、どのボタンも押せなくする", () => {
    render(<LoginButtons returnTo="/" />);

    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    expect(screen.getByRole("button", { name: "GitHub でログイン中" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Google でログイン" })).toBeDisabled();
  });

  it("通信できなくても、失敗を伝えてボタンを押せる状態に戻す", async () => {
    authClient.signIn.social.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<LoginButtons returnTo="/" />);

    fireEvent.click(screen.getByRole("button", { name: "GitHub でログイン" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("ログインできませんでした");
    expect(screen.getByRole("button", { name: "GitHub でログイン" })).toBeEnabled();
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
