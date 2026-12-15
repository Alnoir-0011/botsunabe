import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { authClient, finishSessionCheckLoggedOut, logInAs } from "@test/client/authClient.ts";
import { findToast, toastRegion } from "@test/client/toast.ts";
import { chooseMenuItem, closeUserMenu, logOut, openUserMenu } from "@test/client/userMenu.ts";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppLayout } from "@/client/components/AppLayout.tsx";
import { useToast } from "@/client/lib/toast.ts";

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

const logoutFailureMessage = "ログアウトできませんでした。もう一度お試しください。";

const logoutItem = () => screen.getByRole("menuitem", { name: "ログアウト" });

describe("画面の上部", () => {
  beforeEach(() => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("未ログインなら、ユーザーメニューを出さない", async () => {
    await renderLayout();

    expect(within(screen.getByRole("banner")).queryByRole("button")).not.toBeInTheDocument();
  });

  it("ログイン中は、表示名を出す", async () => {
    logInAs("Taro");

    await renderLayout();

    expect(screen.getByRole("banner")).toHaveTextContent("Taro");
  });

  it("ヘッダーに、名前が「没鍋-ボツナベ-」のリンクを1つだけ出す", async () => {
    await renderLayout();

    expect(
      within(screen.getByRole("banner")).getAllByRole("link", { name: "没鍋-ボツナベ-" }),
    ).toHaveLength(1);
  });

  it("「没鍋-ボツナベ-」のリンクは、トップ（/）へ移る", async () => {
    await renderLayout();

    expect(
      within(screen.getByRole("banner")).getByRole("link", { name: "没鍋-ボツナベ-" }),
    ).toHaveAttribute("href", "/");
  });

  it("ログアウトの前に確認し、取りやめたらログインしたままにする", async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    logInAs("Taro");
    const queryClient = await renderLayout();

    await logOut();

    expect(window.confirm).toHaveBeenCalledWith("ログアウトしますか？");
    expect(authClient.signOut).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(["cards"])).toEqual(["前のユーザーの札"]);
  });

  it("ログアウトしたら、取得済みのデータを消す", async () => {
    logInAs("Taro");
    const queryClient = await renderLayout();

    await logOut();

    expect(authClient.signOut).toHaveBeenCalled();
    await waitFor(() => expect(queryClient.getQueryData(["cards"])).toBeUndefined());
  });

  describe.each([
    [
      "ログアウトに失敗したら",
      () => authClient.signOut.mockResolvedValue({ error: { status: 500 } }),
    ],
    [
      "通信できずにログアウトできないときも",
      () => authClient.signOut.mockRejectedValue(new TypeError("Failed to fetch")),
    ],
  ])("%s", (_name, failSignOut) => {
    it("トーストでそのことを伝える", async () => {
      logInAs("Taro");
      failSignOut();
      await renderLayout();

      await logOut();

      expect(await findToast(logoutFailureMessage)).toBeInTheDocument();
    });

    it("エラーのトーストなので、alert は1つだけで、その内容は失敗のメッセージ", async () => {
      logInAs("Taro");
      failSignOut();
      await renderLayout();

      await logOut();
      await findToast(logoutFailureMessage);

      expect(screen.getAllByRole("alert")).toHaveLength(1);
      expect(screen.getByRole("alert")).toHaveTextContent(logoutFailureMessage);
    });

    it("ヘッダーの中には、失敗のメッセージを出さない", async () => {
      logInAs("Taro");
      failSignOut();
      await renderLayout();

      await logOut();
      await findToast(logoutFailureMessage);

      expect(screen.getByRole("banner")).not.toHaveTextContent(logoutFailureMessage);
    });

    it("取得済みのデータは残す", async () => {
      logInAs("Taro");
      failSignOut();
      const queryClient = await renderLayout();

      await logOut();
      await findToast(logoutFailureMessage);

      expect(queryClient.getQueryData(["cards"])).toEqual(["前のユーザーの札"]);
    });

    it("もう一度押してまた失敗しても、同じメッセージのトーストは1つのまま", async () => {
      logInAs("Taro");
      failSignOut();
      await renderLayout();
      await logOut();
      await findToast(logoutFailureMessage);
      await openUserMenu();
      await waitFor(() => expect(logoutItem()).not.toHaveAttribute("aria-disabled", "true"));

      chooseMenuItem("ログアウト");
      await waitFor(() => expect(authClient.signOut).toHaveBeenCalledTimes(2));
      await openUserMenu();
      await waitFor(() => expect(logoutItem()).not.toHaveAttribute("aria-disabled", "true"));
      await closeUserMenu();

      expect(within(toastRegion()).getAllByText(logoutFailureMessage)).toHaveLength(1);
      expect(screen.getAllByRole("alert")).toHaveLength(1);
    });
  });

  it("ログアウトしている間は、続けて押せない", async () => {
    logInAs("Taro");
    authClient.signOut.mockReturnValue(new Promise(() => {}));
    await renderLayout();

    await logOut();
    await openUserMenu();

    expect(logoutItem()).toHaveAttribute("aria-disabled", "true");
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

const toastMessage = "保存しました。";

// 移動先を "/settings" にするのは、Link の to が実アプリの経路で型付けされ、存在しない経路を書くと型チェックが通らないため
async function renderLayoutWithPages() {
  const rootRoute = createRootRoute({
    component: () => (
      <AppLayout>
        <Outlet />
      </AppLayout>
    ),
  });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <Link to="/settings">別の画面へ</Link>,
  });
  const otherRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    component: () => <p>移動先の画面</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, otherRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("link", { name: "別の画面へ" });
}

function showToast(message: string) {
  const { result } = renderHook(() => useToast());
  act(() => result.current.info(message));
}

// 実時間を待たないのは、消えるアニメーションの待ちを、時計を進めて確かめるため
async function advanceClock(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("トーストの表示場所", () => {
  beforeEach(() => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("画面の中で出したトーストを表示する", async () => {
    await renderLayout();

    showToast(toastMessage);

    expect(screen.getByText(toastMessage)).toBeInTheDocument();
  });

  it("経路を移動しても、出したトーストを残す", async () => {
    await renderLayoutWithPages();
    showToast(toastMessage);

    fireEvent.click(screen.getByRole("link", { name: "別の画面へ" }));
    await screen.findByText("移動先の画面");

    expect(screen.getByText(toastMessage)).toBeInTheDocument();
  });

  it.each([
    ["別のユーザーに切り替わった", () => logInAs("Hanako")],
    ["ログインが切れた", () => finishSessionCheckLoggedOut()],
  ])("%sら、トーストを消す", async (_name, change) => {
    logInAs("Taro");
    await renderLayout();
    vi.useFakeTimers();
    showToast(toastMessage);

    act(change);
    await advanceClock(1000);

    expect(screen.queryByText(toastMessage)).not.toBeInTheDocument();
  });

  it("同じユーザーのままなら、トーストを残す", async () => {
    logInAs("Taro");
    await renderLayout();
    vi.useFakeTimers();
    showToast(toastMessage);

    act(() => logInAs("Taro"));
    await advanceClock(1000);

    expect(screen.getByText(toastMessage)).toBeInTheDocument();
  });

  it("ログアウトに失敗したら、トーストを消さない", async () => {
    logInAs("Taro");
    authClient.signOut.mockResolvedValue({ error: { status: 500 } });
    await renderLayout();
    await openUserMenu();
    vi.useFakeTimers();
    showToast(toastMessage);

    chooseMenuItem("ログアウト");
    await advanceClock(1000);

    expect(screen.getByText(toastMessage)).toBeInTheDocument();
  });

  it("ログイン中かどうかが分かる前に出したトーストは、ユーザーが判明しても消さない", async () => {
    await renderLayout();
    vi.useFakeTimers();
    showToast(toastMessage);

    act(() => logInAs("Taro"));
    await advanceClock(1000);

    expect(screen.getByText(toastMessage)).toBeInTheDocument();
  });
});

const logoutSuccessMessage = "ログアウトしました。";

function holdSignOut() {
  let finish = () => {};
  authClient.signOut.mockReturnValue(
    new Promise<{ error: null }>((resolve) => {
      finish = () => resolve({ error: null });
    }),
  );
  return () => finish();
}

describe("ログアウト成功のトースト", () => {
  beforeEach(() => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("ログアウトに成功したら、成功のトーストを出す", async () => {
    logInAs("Taro");
    await renderLayout();

    await logOut();

    expect(await findToast(logoutSuccessMessage)).toBeInTheDocument();
  });

  it("そのあとセッションが未ログインに変わっても、成功のトーストを残す", async () => {
    logInAs("Taro");
    await renderLayout();
    await openUserMenu();
    vi.useFakeTimers();
    chooseMenuItem("ログアウト");
    await advanceClock(1000);

    act(() => finishSessionCheckLoggedOut());
    await advanceClock(1000);

    expect(within(toastRegion()).getByText(logoutSuccessMessage)).toBeInTheDocument();
  });

  it("ログアウトに成功したあとから、セッションが未ログインに変わるまでの間に出たトーストは、未ログインに変わったときに消し、成功のトーストだけを残す", async () => {
    logInAs("Taro");
    await renderLayout();
    await openUserMenu();
    vi.useFakeTimers();
    chooseMenuItem("ログアウト");
    await advanceClock(1000);
    showToast(toastMessage);

    act(() => finishSessionCheckLoggedOut());
    await advanceClock(1000);

    expect(screen.queryByText(toastMessage)).not.toBeInTheDocument();
    expect(within(toastRegion()).getByText(logoutSuccessMessage)).toBeInTheDocument();
  });

  it("セッションの変化が signOut の完了より先に来ても、成功のトーストを出して残す", async () => {
    logInAs("Taro");
    const finishSignOut = holdSignOut();
    await renderLayout();
    await openUserMenu();
    vi.useFakeTimers();
    chooseMenuItem("ログアウト");

    act(() => finishSessionCheckLoggedOut());
    finishSignOut();
    await advanceClock(1000);

    expect(within(toastRegion()).getByText(logoutSuccessMessage)).toBeInTheDocument();
  });

  it("ログアウト前から出ていたほかのトーストは、ログアウトに成功したら消す", async () => {
    logInAs("Taro");
    await renderLayout();
    await openUserMenu();
    vi.useFakeTimers();
    showToast(toastMessage);

    chooseMenuItem("ログアウト");
    await advanceClock(1000);

    expect(screen.queryByText(toastMessage)).not.toBeInTheDocument();
  });

  it("ログアウトに失敗したら、成功のトーストを出さず、失敗のトーストだけを出す", async () => {
    logInAs("Taro");
    authClient.signOut.mockResolvedValue({ error: { status: 500 } });
    await renderLayout();
    await openUserMenu();
    vi.useFakeTimers();

    chooseMenuItem("ログアウト");
    await advanceClock(1000);

    expect(screen.queryByText(logoutSuccessMessage)).not.toBeInTheDocument();
    expect(within(toastRegion()).getByText(logoutFailureMessage)).toBeInTheDocument();
  });

  it.each([
    ["そのまま別のユーザーに切り替わった", [() => logInAs("Hanako")]],
    [
      "未ログインになったあと、再ログインして別のユーザーに切り替わった",
      [() => finishSessionCheckLoggedOut(), () => logInAs("Taro"), () => logInAs("Hanako")],
    ],
  ])(
    "ログアウトのあと、%sら、成功のトーストも含めて全部のトーストを消す",
    async (_name, changes) => {
      logInAs("Taro");
      await renderLayout();
      await openUserMenu();
      vi.useFakeTimers();
      chooseMenuItem("ログアウト");
      await advanceClock(1000);

      for (const change of changes) {
        act(change);
      }
      await advanceClock(1000);

      expect(screen.queryByText(logoutSuccessMessage)).not.toBeInTheDocument();
    },
  );

  it("ログアウトで未ログインになったあと、再ログインして期限切れになったら、そのとき出ていたトーストを消す", async () => {
    logInAs("Taro");
    await renderLayout();
    await openUserMenu();
    vi.useFakeTimers();
    chooseMenuItem("ログアウト");
    await advanceClock(1000);
    act(() => finishSessionCheckLoggedOut());
    act(() => logInAs("Taro"));
    showToast(toastMessage);

    act(() => finishSessionCheckLoggedOut());
    await advanceClock(1000);

    expect(screen.queryByText(toastMessage)).not.toBeInTheDocument();
  });

  it("期限切れで未ログインになっても、成功のトーストは出さない", async () => {
    logInAs("Taro");
    await renderLayout();
    vi.useFakeTimers();

    act(() => finishSessionCheckLoggedOut());
    await advanceClock(1000);

    expect(screen.queryByText(logoutSuccessMessage)).not.toBeInTheDocument();
  });
});
