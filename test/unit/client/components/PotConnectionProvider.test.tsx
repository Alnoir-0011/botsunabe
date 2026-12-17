import {
  finishSessionCheckLoggedOut,
  keepSessionPending,
  logInAs,
} from "@test/client/authClient.ts";
import { FakeWebSocket } from "@test/client/fakeWebSocket.ts";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PotConnectionProvider } from "@/client/components/PotConnectionProvider.tsx";
import { usePotConnection } from "@/client/lib/PotConnectionContext.ts";
import type { PotView } from "@/shared/pot-view.ts";

const view: PotView = {
  role: "member",
  capacity: 4,
  rounds: 3,
  handSize: 3,
  stage: "waiting",
  round: null,
  members: [{ seat: 0, nickname: "奉行太郎", isHost: true, isMe: false, handCount: 0 }],
};

function Probe() {
  const { status, view: current, retry } = usePotConnection();
  return (
    <>
      <p data-testid="status">{status}</p>
      <p data-testid="members">{current?.members.map((member) => member.nickname).join(",")}</p>
      <button type="button" onClick={retry}>
        retry
      </button>
    </>
  );
}

function RetryCapture({ seen }: { seen: Array<() => void> }) {
  seen.push(usePotConnection().retry);
  return null;
}

function renderProvider(potId = "pot-1") {
  return render(
    <PotConnectionProvider potId={potId}>
      <Probe />
    </PotConnectionProvider>,
  );
}

beforeEach(() => {
  FakeWebSocket.install();
  vi.stubGlobal("fetch", async () => Response.json({ error: "x" }, { status: 500 }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PotConnectionProvider", () => {
  it("接続の状態が変わっても、retry は同じ関数のまま（待ち時間を測る側が、やり直さないため）", () => {
    const seen: Array<() => void> = [];
    render(
      <PotConnectionProvider potId="pot-1">
        <RetryCapture seen={seen} />
      </PotConnectionProvider>,
    );

    act(() => FakeWebSocket.latest.open());
    act(() => FakeWebSocket.latest.receive({ type: "state", view }));

    expect(seen.length).toBeGreaterThan(1);
    expect(new Set(seen).size).toBe(1);
  });

  it("鍋の WebSocket につないで、受け取った状態を子に渡す", () => {
    renderProvider();

    act(() => FakeWebSocket.latest.open());
    act(() => FakeWebSocket.latest.receive({ type: "state", view }));

    expect(screen.getByTestId("status")).toHaveTextContent("open");
    expect(screen.getByTestId("members")).toHaveTextContent("奉行太郎");
  });

  it("ログイン状態の確認が終わるまで、つながない", () => {
    keepSessionPending();

    renderProvider();

    expect(FakeWebSocket.instances).toHaveLength(0);
  });

  it("ログイン状態の確認が終わったら、つなぐ", () => {
    keepSessionPending();
    renderProvider();

    act(() => finishSessionCheckLoggedOut());

    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("ログインしているユーザーが変わったら、前の接続を閉じて、状態を捨ててつなぎ直す", () => {
    logInAs("taro");
    renderProvider();
    const first = FakeWebSocket.latest;
    act(() => first.open());
    act(() => first.receive({ type: "state", view }));

    act(() => logInAs("hanako"));

    expect(first.closed).toBe(true);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(screen.getByTestId("members")).toBeEmptyDOMElement();
  });

  it("確認の取り直しで一瞬 pending に戻っても、同じ人なら、接続を張り直さない", () => {
    renderProvider();
    const first = FakeWebSocket.latest;
    act(() => first.open());
    act(() => first.receive({ type: "state", view }));

    act(() => keepSessionPending());
    act(() => finishSessionCheckLoggedOut());

    expect(first.closed).toBe(false);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(screen.getByTestId("members")).toHaveTextContent("奉行太郎");
  });

  it("ログアウトしたら、前の接続を閉じて、つなぎ直す", () => {
    logInAs("taro");
    renderProvider();
    const first = FakeWebSocket.latest;

    act(() => finishSessionCheckLoggedOut());

    expect(first.closed).toBe(true);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("画面から再試行すると、つなぎ直す", () => {
    renderProvider();

    act(() => screen.getByRole("button", { name: "retry" }).click());

    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("画面を離れたら、接続を閉じる", () => {
    const { unmount } = renderProvider();
    const socket = FakeWebSocket.latest;

    unmount();

    expect(socket.closed).toBe(true);
  });
});
