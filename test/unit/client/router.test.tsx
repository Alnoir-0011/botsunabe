import { createMemoryHistory } from "@tanstack/react-router";
import { logInAs } from "@test/client/authClient.ts";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/client/App.tsx";
import { createAppRouter } from "@/client/router.ts";

vi.mock("@/client/screens/HistoryScreen.tsx", () => ({
  HistoryScreen: () => {
    throw new Error("描画に失敗");
  },
}));

describe("画面の描画に失敗したとき", () => {
  it("アプリ名を残して「エラーが起きました」を表示する", async () => {
    logInAs("Taro");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ["/history"] }))} />);

    expect(
      await screen.findByRole("heading", { level: 1, name: "エラーが起きました" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("banner")).toHaveTextContent("没鍋");
    vi.restoreAllMocks();
  });
});
