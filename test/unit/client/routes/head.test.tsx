import { createMemoryHistory } from "@tanstack/react-router";
import { logInAs } from "@test/client/authClient.ts";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

vi.mock("@/client/screens/JoinScreen.tsx", () => ({ JoinScreen: () => <p>参加の画面</p> }));
vi.mock("@/client/screens/StashScreen.tsx", () => ({ StashScreen: () => <p>手札置き場の画面</p> }));
vi.mock("@/client/screens/HistoryScreen.tsx", () => ({ HistoryScreen: () => <p>履歴の画面</p> }));

describe("画面ごとの <title>", () => {
  it.each([
    ["/", "没鍋"],
    ["/terms", "利用規約 - 没鍋"],
    ["/privacy", "プライバシーポリシー - 没鍋"],
    ["/join/abc", "鍋に参加 - 没鍋"],
    ["/cards", "手札置き場 - 没鍋"],
    ["/history", "履歴 - 没鍋"],
  ])("%s を開くと、タブの題名が「%s」になる", async (path, title) => {
    logInAs("Taro");

    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: [path] }))} />);

    await waitFor(() => expect(document.title).toBe(title));
    expect(document.querySelectorAll("title")).toHaveLength(1);
  });

  it("未ログインで /login を開くと、タブの題名が「ログイン - 没鍋」になる", async () => {
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ["/login"] }))} />);

    await waitFor(() => expect(document.title).toBe("ログイン - 没鍋"));
  });

  it("画面を移ると、題名も移った先に変わる", async () => {
    const router = createAppRouter(createMemoryHistory({ initialEntries: ["/terms"] }));
    render(<App router={router} />);
    await waitFor(() => expect(document.title).toBe("利用規約 - 没鍋"));

    await router.navigate({ to: "/privacy" });

    await waitFor(() => expect(document.title).toBe("プライバシーポリシー - 没鍋"));
    expect(
      screen.getByRole("heading", { level: 1, name: "プライバシーポリシー" }),
    ).toBeInTheDocument();
  });
});
