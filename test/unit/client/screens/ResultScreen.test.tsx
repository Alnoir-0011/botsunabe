import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { logInAs } from "@test/client/authClient.ts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PotConnectionContext } from "@/client/lib/PotConnectionContext.ts";
import { PotRoom } from "@/client/screens/PotRoom.tsx";
import type { HostView, MemberView, PotMemberView } from "@/shared/pot-view.ts";

const members: PotMemberView[] = [
  { seat: 0, nickname: "奉行太郎", isHost: true, isMe: true, handCount: 3 },
  { seat: 1, nickname: "ゲスト花子", isHost: false, isMe: false, handCount: 3 },
];

const memberView: MemberView = {
  role: "member",
  capacity: 2,
  rounds: 3,
  handSize: 3,
  members,
  stage: "result",
  round: { number: 3 },
  results: [
    {
      round: 1,
      seasoning: "junkApp",
      dish: {
        title: "寝落ち会議室",
        tagline: "会議が長引くほど画面が暗くなるビデオ会議",
      },
    },
    { round: 2, seasoning: "tool", dish: null },
    {
      round: 3,
      seasoning: "plain",
      dish: {
        title: "褒め殺しToDo",
        tagline: "褒めすぎて、やる前に終わった気になるToDo",
      },
    },
  ],
};

const hostView: HostView = {
  ...memberView,
  role: "host",
  drawnCards: "keep",
  inviteToken: "invite-token_1",
};

// Link を使うので、最小のルーターで包む。移動先を実アプリの経路にするのは、Link の to が経路で型付けされているため
async function renderResult(view: MemberView | HostView, status: "open" | "closed" = "open") {
  const rootRoute = createRootRoute({ component: () => <PotRoom stage="result" /> });
  const routes = ["/", "/history", "/cards", "/pots/$potId/register"].map((path) =>
    createRoute({ getParentRoute: () => rootRoute, path, component: () => null }),
  );
  const router = createRouter({
    routeTree: rootRoute.addChildren(routes),
    history: createMemoryHistory({ initialEntries: ["/cards"] }),
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PotConnectionContext.Provider
        value={{ potId: "pot-1", status, view, retry: () => {}, send: () => {} }}
      >
        <RouterProvider router={router} />
      </PotConnectionContext.Provider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument());
  return router;
}

const usedCardResponse = () =>
  new Response(
    JSON.stringify({
      used: { title: "自分の没ネタ", description: "自分の説明", reason: "自分の理由", round: 3 },
    }),
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("結果の画面（S-07）", () => {
  it("全ラウンドの一品を、ラウンドの順に、味付けといっしょに並べる", async () => {
    await renderResult(memberView);

    expect(screen.getByRole("heading", { level: 2, name: "完成品一覧" })).toBeInTheDocument();
    expect(screen.getByText("全3ラウンドの没鍋")).toBeInTheDocument();
    const items = within(screen.getByRole("list", { name: "全ラウンドの一品" })).getAllByRole(
      "listitem",
    );
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("ラウンド1 ・ 味付け：クソアプリ");
    expect(items[0]).toHaveTextContent("寝落ち会議室");
    expect(items[0]).toHaveTextContent("会議が長引くほど画面が暗くなるビデオ会議");
    expect(items[2]).toHaveTextContent("ラウンド3 ・ 味付け：素焼き（味付けなし）");
    expect(items[2]).toHaveTextContent("褒め殺しToDo");
  });

  it("一品なしで確定したラウンドは、焦げたことを伝える", async () => {
    await renderResult(memberView);

    const items = screen.getAllByRole("listitem");
    expect(items[1]).toHaveTextContent("ラウンド2 ・ 味付け：ツール");
    expect(items[1]).toHaveTextContent("焦げ（一品なし）");
    expect(items[1]).toHaveTextContent("煮込み直しでも焦げたため、このラウンドは一品なし");
  });

  it("最後のラウンドに使われた自分の札を、結果の画面でも HTTP で取って出す", async () => {
    const fetchMock = vi.fn(async (_url: string) => usedCardResponse());
    vi.stubGlobal("fetch", fetchMock);

    await renderResult(memberView);

    const card = await screen.findByRole("region", { name: "使われたあなたの札" });
    expect(card).toHaveTextContent("最後の一品に使われた、あなたの札");
    expect(card).toHaveTextContent("自分の没ネタ");
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/pots/pot-1/used-card");
  });

  it("最後のラウンドが一品なしのときは、使われた札を取りに行かない", async () => {
    const fetchMock = vi.fn(async (_url: string) => usedCardResponse());
    vi.stubGlobal("fetch", fetchMock);
    const lastBurnt: MemberView = {
      ...memberView,
      results: memberView.results.slice(0, 2),
    } as MemberView;

    await renderResult(lastBurnt);

    expect(screen.queryByRole("region", { name: "使われたあなたの札" })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("結果の画面から離れる", () => {
  it.each([
    ["奉行", hostView],
    ["奉行以外", memberView],
  ])("%sにも、同じ操作を出す（「鍋を閉じる」は出さない）", async (_name, view) => {
    await renderResult(view);

    expect(screen.getByRole("link", { name: "トップへ" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "鍋を閉じる" })).not.toBeInTheDocument();
    expect(screen.getByText("全員がこの画面を離れると、鍋は閉じます。")).toBeInTheDocument();
  });

  it("ログイン中には「履歴」も出し、未ログインには出さない", async () => {
    await renderResult(memberView);
    expect(screen.queryByRole("link", { name: "履歴" })).not.toBeInTheDocument();

    act(() => logInAs("太郎"));

    expect(await screen.findByRole("link", { name: "履歴" })).toBeInTheDocument();
  });

  it("ゲストにだけ「札を持ち帰る」を出し、押すと S-08 へ移る", async () => {
    const router = await renderResult(memberView);

    await act(async () => screen.getByRole("link", { name: "札を持ち帰る" }).click());

    await waitFor(() => expect(router.state.location.pathname).toBe("/pots/pot-1/register"));
  });

  it("ログイン中には「札を持ち帰る」を出さない", async () => {
    logInAs("太郎");

    await renderResult(memberView);

    expect(screen.queryByRole("link", { name: "札を持ち帰る" })).not.toBeInTheDocument();
  });

  it("「トップへ」でトップへ、「履歴」で履歴へ移る", async () => {
    logInAs("太郎");
    const router = await renderResult(hostView);

    await act(async () => screen.getByRole("link", { name: "トップへ" }).click());
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));

    await act(async () => screen.getByRole("link", { name: "履歴" }).click());
    await waitFor(() => expect(router.state.location.pathname).toBe("/history"));
  });
});

describe("鍋が閉じたあと", () => {
  it("閉じたことを伝え、最後の状態は出さない。未ログインにはトップへのリンクだけを出す", async () => {
    await renderResult(hostView, "closed");

    expect(await screen.findByText("鍋が閉じました。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "トップへ" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "履歴を見る" })).not.toBeInTheDocument();
    expect(screen.queryByText("寝落ち会議室")).not.toBeInTheDocument();
  });

  it("ログイン中には、履歴へのリンクも出す", async () => {
    logInAs("太郎");

    await renderResult(hostView, "closed");

    expect(await screen.findByRole("link", { name: "履歴を見る" })).toBeInTheDocument();
  });
});
