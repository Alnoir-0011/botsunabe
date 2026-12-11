import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authClient, logInAs } from "../../../test/client/authClient.ts";
import { AppLayout } from "./AppLayout.tsx";

function renderLayout() {
  const queryClient = new QueryClient();
  queryClient.setQueryData(["cards"], ["前のユーザーの札"]);
  render(
    <QueryClientProvider client={queryClient}>
      <AppLayout>中身</AppLayout>
    </QueryClientProvider>,
  );
  return queryClient;
}

describe("画面の上部", () => {
  beforeEach(() => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("未ログインなら、ログアウトを出さない", () => {
    renderLayout();

    expect(screen.queryByRole("button", { name: "ログアウト" })).not.toBeInTheDocument();
  });

  it("ログイン中は、表示名を出す", () => {
    logInAs("Taro");

    renderLayout();

    expect(screen.getByRole("banner")).toHaveTextContent("Taro");
  });

  it("ログアウトの前に確認し、取りやめたらログインしたままにする", () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    logInAs("Taro");
    const queryClient = renderLayout();

    fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));

    expect(window.confirm).toHaveBeenCalledWith("ログアウトしますか？");
    expect(authClient.signOut).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(["cards"])).toEqual(["前のユーザーの札"]);
  });

  it("ログアウトしたら、取得済みのデータを消す", async () => {
    logInAs("Taro");
    const queryClient = renderLayout();

    fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));

    expect(authClient.signOut).toHaveBeenCalled();
    await waitFor(() => expect(queryClient.getQueryData(["cards"])).toBeUndefined());
  });

  it("ログアウトに失敗したら、そのことを伝え、データは残す", async () => {
    logInAs("Taro");
    authClient.signOut.mockResolvedValue({ error: { status: 500 } });
    const queryClient = renderLayout();

    fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("ログアウトできませんでした");
    expect(queryClient.getQueryData(["cards"])).toEqual(["前のユーザーの札"]);
  });
});
