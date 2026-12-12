import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { authClient, finishSessionCheckLoggedOut, logInAs } from "@test/client/authClient.ts";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppLayout } from "@/client/components/AppLayout.tsx";

async function renderLayout() {
  const queryClient = new QueryClient();
  queryClient.setQueryData(["cards"], ["前のユーザーの札"]);
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <AppLayout>中身</AppLayout> }),
    history: createMemoryHistory(),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("banner");
  return queryClient;
}

describe("画面の上部", () => {
  beforeEach(() => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("未ログインなら、ログアウトを出さない", async () => {
    await renderLayout();

    expect(screen.queryByRole("button", { name: "ログアウト" })).not.toBeInTheDocument();
  });

  it("ログイン中は、表示名を出す", async () => {
    logInAs("Taro");

    await renderLayout();

    expect(screen.getByRole("banner")).toHaveTextContent("Taro");
  });

  it("ログアウトの前に確認し、取りやめたらログインしたままにする", async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    logInAs("Taro");
    const queryClient = await renderLayout();

    fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));

    expect(window.confirm).toHaveBeenCalledWith("ログアウトしますか？");
    expect(authClient.signOut).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(["cards"])).toEqual(["前のユーザーの札"]);
  });

  it("ログアウトしたら、取得済みのデータを消す", async () => {
    logInAs("Taro");
    const queryClient = await renderLayout();

    fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));

    expect(authClient.signOut).toHaveBeenCalled();
    await waitFor(() => expect(queryClient.getQueryData(["cards"])).toBeUndefined());
  });

  it("ログアウトに失敗したら、そのことを伝え、データは残す", async () => {
    logInAs("Taro");
    authClient.signOut.mockResolvedValue({ error: { status: 500 } });
    const queryClient = await renderLayout();

    fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("ログアウトできませんでした");
    expect(queryClient.getQueryData(["cards"])).toEqual(["前のユーザーの札"]);
  });

  it("通信できずにログアウトできないときも、そのことを伝え、データは残す", async () => {
    logInAs("Taro");
    authClient.signOut.mockRejectedValue(new TypeError("Failed to fetch"));
    const queryClient = await renderLayout();

    fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("ログアウトできませんでした");
    expect(queryClient.getQueryData(["cards"])).toEqual(["前のユーザーの札"]);
  });

  it("ログアウトしている間は、続けて押せない", async () => {
    logInAs("Taro");
    authClient.signOut.mockReturnValue(new Promise(() => {}));
    await renderLayout();

    fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));

    expect(screen.getByRole("button", { name: "ログアウト" })).toBeDisabled();
  });

  it.each([
    ["別のユーザーに切り替わった", () => logInAs("Hanako")],
    ["ログインが切れた", () => finishSessionCheckLoggedOut()],
  ])("%sら、取得済みのデータを消す", async (_name, change) => {
    logInAs("Taro");
    const queryClient = await renderLayout();

    act(change);

    expect(queryClient.getQueryData(["cards"])).toBeUndefined();
  });

  it("同じユーザーのままなら、取得済みのデータを残す", async () => {
    logInAs("Taro");
    const queryClient = await renderLayout();

    act(() => logInAs("Taro"));

    expect(queryClient.getQueryData(["cards"])).toEqual(["前のユーザーの札"]);
  });
});
