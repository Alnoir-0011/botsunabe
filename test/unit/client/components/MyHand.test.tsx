import { logInAs } from "@test/client/authClient.ts";
import { renderWithPotConnection } from "@test/client/potConnection.tsx";
import { findToast } from "@test/client/toast.ts";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MyHand } from "@/client/components/MyHand.tsx";
import { Toaster } from "@/client/components/Toaster.tsx";
import type { HandCardView } from "@/shared/pot-hand.ts";
import type { MemberView } from "@/shared/pot-view.ts";

const baseView: MemberView = {
  role: "member",
  capacity: 4,
  rounds: 3,
  handSize: 3,
  stage: "waiting",
  round: null,
  members: [
    { seat: 0, nickname: "奉行太郎", isHost: true, isMe: false, handCount: 0 },
    { seat: 1, nickname: "ゲスト花子", isHost: false, isMe: true, handCount: 0 },
  ],
};

const viewWith = (handCount: number): MemberView => ({
  ...baseView,
  members: baseView.members.map((member) => (member.isMe ? { ...member, handCount } : member)),
});

const handCard = (index: number, sourceCardId: string | null = null): HandCardView => ({
  id: `hand-${index}`,
  sourceCardId,
  title: `手札${index}`,
  description: `手札の説明${index}`,
  reason: `手札の理由${index}`,
});

type Call = { method: string; path: string; body: unknown };

let hand: HandCardView[];
let stash: { id: string; title: string; description: string; reason: string }[];
let calls: Call[];
let overrides: Record<string, { status: number; body?: unknown }>;

function respond(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status });
}

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://localhost");
  const method = init?.method ?? "GET";
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
  calls.push({ method, path: url.pathname, body });
  const override = overrides[`${method} ${url.pathname}`];
  if (override) {
    return respond(override.status, override.body);
  }
  if (url.pathname === "/api/cards" && method === "GET") {
    return respond(200, { cards: stash, nextCursor: null, total: stash.length });
  }
  if (url.pathname === "/api/cards" && method === "POST") {
    const created = { id: `new-card-${stash.length}`, ...body };
    stash = [created, ...stash];
    return respond(201, { card: created });
  }
  if (url.pathname === "/api/pots/pot-1/hand" && method === "GET") {
    return respond(200, { hand });
  }
  if (url.pathname === "/api/pots/pot-1/hand" && method === "POST") {
    const added: HandCardView[] = body.cardIds
      ? body.cardIds.map((id: string, index: number) => ({
          ...handCard(hand.length + index + 1, id),
          title: stash.find((card) => card.id === id)?.title ?? "",
        }))
      : body.cards.map((card: object, index: number) => ({
          ...handCard(hand.length + index + 1),
          ...card,
        }));
    hand = [...hand, ...added];
    return respond(201, { hand });
  }
  if (url.pathname.startsWith("/api/pots/pot-1/hand/") && method === "PUT") {
    hand = hand.map((card) =>
      `/api/pots/pot-1/hand/${card.id}` === url.pathname ? { ...card, ...body } : card,
    );
    return respond(200, { hand });
  }
  if (url.pathname.startsWith("/api/pots/pot-1/hand/") && method === "DELETE") {
    hand = hand.filter((card) => `/api/pots/pot-1/hand/${card.id}` !== url.pathname);
    return respond(204);
  }
  return respond(404);
}

const writes = () => calls.filter((call) => call.method !== "GET");

function renderHand(view: MemberView) {
  return renderWithPotConnection(
    <>
      <Toaster />
      <MyHand view={view} />
    </>,
    { view },
  );
}

function fillCard(scope: ReturnType<typeof within>, title: string) {
  fireEvent.change(scope.getByLabelText("タイトル"), { target: { value: title } });
  fireEvent.change(scope.getByLabelText("一言説明"), { target: { value: `${title}の説明` } });
  fireEvent.change(scope.getByLabelText("没になった理由"), { target: { value: `${title}の理由` } });
}

beforeEach(() => {
  hand = [];
  stash = [];
  calls = [];
  overrides = {};
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("自分の手札の表示", () => {
  it("持ち込んだ札を、タイトルと一言説明つきで出す", async () => {
    hand = [handCard(1), handCard(2)];

    renderHand(viewWith(2));

    const list = await screen.findByRole("list", { name: "自分の手札" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(list).toHaveTextContent("手札1");
    expect(list).toHaveTextContent("手札の説明2");
  });

  it("自分の手札の枚数を出す", async () => {
    renderHand(viewWith(2));

    expect(await screen.findByText("自分の手札 2 / 3枚")).toBeInTheDocument();
  });

  it("手札の枚数が変わったら、手札を取り直す", async () => {
    hand = [handCard(1)];
    const { rerender } = renderHand(viewWith(1));
    await screen.findByText("手札1");
    hand = [handCard(1), handCard(2)];

    // view を差し替えるのは、WebSocket の通知で状態が置き換わる状況を再現するため
    rerender(<MyHand view={viewWith(2)} />);

    await screen.findByText("手札2");
  });

  it("手札を読み込めなかったら、画面内に伝えて、もう一度読み込める", async () => {
    overrides["GET /api/pots/pot-1/hand"] = { status: 500 };
    renderHand(viewWith(1));
    expect(await screen.findByRole("alert")).toHaveTextContent("手札を読み込めませんでした。");
    delete overrides["GET /api/pots/pot-1/hand"];
    hand = [handCard(1)];

    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));

    await screen.findByText("手札1");
  });
});

describe("ボタンの出し分け", () => {
  it("ゲストには、「札を作る」だけを出す。ログインへは誘導しない", async () => {
    renderHand(baseView);

    expect(await screen.findByRole("button", { name: "札を作る" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "手札置き場から選ぶ" })).not.toBeInTheDocument();
    expect(screen.queryByText(/ログイン/)).not.toBeInTheDocument();
  });

  it("ログイン中は、「手札置き場から選ぶ」と「札を作る」の両方を出す", async () => {
    logInAs("Taro");

    renderHand(baseView);

    expect(await screen.findByRole("button", { name: "手札置き場から選ぶ" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "札を作る" })).toBeEnabled();
  });

  it("手札がそろったら、どちらも押せなくして、そろっていることを伝える", async () => {
    logInAs("Taro");
    hand = [handCard(1), handCard(2), handCard(3)];

    renderHand(viewWith(3));

    expect(await screen.findByText("手札がそろっています。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "手札置き場から選ぶ" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "札を作る" })).toBeDisabled();
  });
});

describe("ゲストが札を作る", () => {
  it("保存すると、作った札の中身だけを鍋に送り、手札に出して、トーストで伝える", async () => {
    renderHand(baseView);
    fireEvent.click(await screen.findByRole("button", { name: "札を作る" }));
    const form = within(await screen.findByRole("dialog", { name: "札を作る" }));

    fillCard(form, "ゲストの札");
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    await findToast("手札に持ち込みました。");
    expect(writes()).toEqual([
      {
        method: "POST",
        path: "/api/pots/pot-1/hand",
        body: {
          cards: [
            {
              title: "ゲストの札",
              description: "ゲストの札の説明",
              reason: "ゲストの札の理由",
            },
          ],
        },
      },
    ]);
    await screen.findByRole("list", { name: "自分の手札" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "札を作る" })).not.toBeInTheDocument(),
    );
  });

  it("入力ルールに合わない札は、送らずに、項目の下に伝える", async () => {
    renderHand(baseView);
    fireEvent.click(await screen.findByRole("button", { name: "札を作る" }));
    const form = within(await screen.findByRole("dialog", { name: "札を作る" }));

    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByText("タイトルを入力してください。")).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("持ち込めなかったら、モーダルの中に理由を伝えて、入力を残す", async () => {
    overrides["POST /api/pots/pot-1/hand"] = { status: 409 };
    renderHand(baseView);
    fireEvent.click(await screen.findByRole("button", { name: "札を作る" }));
    const form = within(await screen.findByRole("dialog", { name: "札を作る" }));

    fillCard(form, "ゲストの札");
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByRole("alert")).toHaveTextContent(
      "手札がそろっているか、鍋がすでに始まっています。",
    );
    expect(form.getByLabelText("タイトル")).toHaveValue("ゲストの札");
  });

  it("回数制限（429）のときは、しばらく待つよう伝える", async () => {
    overrides["POST /api/pots/pot-1/hand"] = { status: 429 };
    renderHand(baseView);
    fireEvent.click(await screen.findByRole("button", { name: "札を作る" }));
    const form = within(await screen.findByRole("dialog", { name: "札を作る" }));

    fillCard(form, "ゲストの札");
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByRole("alert")).toHaveTextContent("操作が多すぎます");
  });
});

describe("ログインユーザーが札を作る", () => {
  it("手札置き場へ保存してから、保存した札の ID で持ち込む", async () => {
    logInAs("Taro");
    renderHand(baseView);
    fireEvent.click(await screen.findByRole("button", { name: "札を作る" }));
    const form = within(await screen.findByRole("dialog", { name: "札を作る" }));

    fillCard(form, "ログインの札");
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    await findToast("手札に持ち込みました。");
    expect(writes()).toEqual([
      {
        method: "POST",
        path: "/api/cards",
        body: {
          title: "ログインの札",
          description: "ログインの札の説明",
          reason: "ログインの札の理由",
        },
      },
      { method: "POST", path: "/api/pots/pot-1/hand", body: { cardIds: ["new-card-0"] } },
    ]);
  });

  it("保存だけ成功して持ち込めなかったら、保存済みであることを伝えて閉じる。やり直しで2枚作らせない", async () => {
    logInAs("Taro");
    overrides["POST /api/pots/pot-1/hand"] = { status: 409 };
    renderHand(baseView);
    fireEvent.click(await screen.findByRole("button", { name: "札を作る" }));
    const form = within(await screen.findByRole("dialog", { name: "札を作る" }));

    fillCard(form, "ログインの札");
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await findToast(/手札置き場には保存しました。/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "札を作る" })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText("手札に持ち込みました。")).not.toBeInTheDocument();
    expect(writes().filter((call) => call.path === "/api/cards")).toHaveLength(1);
  });

  it("手札置き場への保存に失敗したら、持ち込まない", async () => {
    logInAs("Taro");
    overrides["POST /api/cards"] = { status: 429 };
    renderHand(baseView);
    fireEvent.click(await screen.findByRole("button", { name: "札を作る" }));
    const form = within(await screen.findByRole("dialog", { name: "札を作る" }));

    fillCard(form, "ログインの札");
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByRole("alert")).toHaveTextContent("操作が多すぎます");
    expect(writes().map((call) => call.path)).toEqual(["/api/cards"]);
  });
});

describe("手札置き場から選ぶ", () => {
  const stashCards = [1, 2, 3, 4].map((index) => ({
    id: `card-${index}`,
    title: `札${index}`,
    description: `説明${index}`,
    reason: `理由${index}`,
  }));

  async function openPicker(view: MemberView) {
    logInAs("Taro");
    stash = stashCards;
    renderHand(view);
    fireEvent.click(await screen.findByRole("button", { name: "手札置き場から選ぶ" }));
    return within(await screen.findByRole("dialog", { name: "手札置き場から選ぶ" }));
  }

  it("開くまでは、手札置き場の一覧を取りに行かない", async () => {
    logInAs("Taro");
    renderHand(baseView);
    await screen.findByRole("button", { name: "手札置き場から選ぶ" });

    expect(calls.filter((call) => call.path === "/api/cards")).toEqual([]);
  });

  it("手札置き場の札を並べ、残り枠を伝える", async () => {
    const picker = await openPicker(viewWith(1));

    expect(await picker.findByRole("checkbox", { name: /札1/ })).toBeInTheDocument();
    expect(picker.getAllByRole("checkbox")).toHaveLength(4);
    expect(picker.getByText(/あと2枚まで選べます/)).toBeInTheDocument();
  });

  it("残り枠の数まで選ぶと、ほかの札は選べなくなる。選び直せば戻る", async () => {
    const picker = await openPicker(viewWith(1));
    fireEvent.click(await picker.findByRole("checkbox", { name: /札1/ }));
    fireEvent.click(picker.getByRole("checkbox", { name: /札2/ }));

    expect(picker.getByRole("checkbox", { name: /札3/ })).toBeDisabled();
    expect(picker.getByRole("checkbox", { name: /札1/ })).toBeEnabled();

    fireEvent.click(picker.getByRole("checkbox", { name: /札2/ }));

    expect(picker.getByRole("checkbox", { name: /札3/ })).toBeEnabled();
  });

  it("持ち込み済みの札は、選べず、持ち込み済みであることを伝える", async () => {
    hand = [handCard(1, "card-2")];

    const picker = await openPicker(viewWith(1));

    const brought = await picker.findByRole("checkbox", { name: /札2/ });
    await waitFor(() => expect(brought).toBeDisabled());
    expect(picker.getByText("持ち込み済み")).toBeInTheDocument();
  });

  it("選んだ札の ID を1回の送信で持ち込み、閉じて、トーストで伝える", async () => {
    const picker = await openPicker(baseView);
    fireEvent.click(await picker.findByRole("checkbox", { name: /札1/ }));
    fireEvent.click(picker.getByRole("checkbox", { name: /札3/ }));

    fireEvent.click(picker.getByRole("button", { name: "持ち込む" }));

    await findToast("手札に持ち込みました。");
    expect(writes()).toEqual([
      { method: "POST", path: "/api/pots/pot-1/hand", body: { cardIds: ["card-1", "card-3"] } },
    ]);
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "手札置き場から選ぶ" })).not.toBeInTheDocument(),
    );
    await screen.findByRole("list", { name: "自分の手札" });
  });

  it("何も選んでいない間は、持ち込めない", async () => {
    const picker = await openPicker(baseView);
    await picker.findByRole("checkbox", { name: /札1/ });

    expect(picker.getByRole("button", { name: "持ち込む" })).toBeDisabled();
  });

  it("持ち込めなかったら、モーダルを開いたまま、理由を伝える", async () => {
    overrides["POST /api/pots/pot-1/hand"] = { status: 409 };
    const picker = await openPicker(baseView);
    fireEvent.click(await picker.findByRole("checkbox", { name: /札1/ }));

    fireEvent.click(picker.getByRole("button", { name: "持ち込む" }));

    expect(await picker.findByRole("alert")).toHaveTextContent("手札がそろっているか");
    expect(screen.getByRole("dialog", { name: "手札置き場から選ぶ" })).toBeInTheDocument();
  });

  it("手札置き場に札がなければ、札を作るよう案内する", async () => {
    logInAs("Taro");
    renderHand(baseView);
    fireEvent.click(await screen.findByRole("button", { name: "手札置き場から選ぶ" }));

    const picker = within(await screen.findByRole("dialog", { name: "手札置き場から選ぶ" }));

    expect(await picker.findByText(/手札置き場に札がありません/)).toBeInTheDocument();
  });
});

describe("手札を外す", () => {
  it("外すと、手札から消え、トーストで伝える", async () => {
    hand = [handCard(1), handCard(2)];
    renderHand(viewWith(2));

    fireEvent.click(await screen.findByRole("button", { name: "手札1を外す" }));

    await findToast("手札から外しました。");
    expect(writes()).toEqual([
      { method: "DELETE", path: "/api/pots/pot-1/hand/hand-1", body: undefined },
    ]);
    await waitFor(() => expect(screen.queryByText("手札1")).not.toBeInTheDocument());
    expect(screen.getByText("手札2")).toBeInTheDocument();
  });

  it("外せなかったら、その札の中に理由を伝える", async () => {
    hand = [handCard(1), handCard(2)];
    overrides["DELETE /api/pots/pot-1/hand/hand-1"] = { status: 409 };
    renderHand(viewWith(2));

    fireEvent.click(await screen.findByRole("button", { name: "手札1を外す" }));

    const item = (await screen.findByText("手札1")).closest("li");
    expect(await within(item as HTMLElement).findByRole("alert")).toHaveTextContent(
      "鍋がすでに始まっているため、手札を変えられません。",
    );
    expect(screen.getByText("手札2").closest("li")).not.toHaveTextContent("手札を変えられません");
  });

  it("すでに外されていた（404）ときは、失敗にせず、手札を取り直す", async () => {
    hand = [handCard(1)];
    overrides["DELETE /api/pots/pot-1/hand/hand-1"] = { status: 404 };
    renderHand(viewWith(1));
    fireEvent.click(await screen.findByRole("button", { name: "手札1を外す" }));
    hand = [];

    await waitFor(() => expect(screen.queryByText("手札1")).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("手札を編集する", () => {
  async function openEdit(title: string) {
    fireEvent.click(await screen.findByRole("button", { name: `${title}を編集` }));
    return within(await screen.findByRole("dialog", { name: "札を編集" }));
  }

  it("持ち込んだ札の今の中身が入った、編集のモーダルを開く", async () => {
    hand = [handCard(1), handCard(2)];
    renderHand(viewWith(2));

    const form = await openEdit("手札2");

    expect(form.getByLabelText("タイトル")).toHaveValue("手札2");
    expect(form.getByLabelText("一言説明")).toHaveValue("手札の説明2");
    expect(form.getByLabelText("没になった理由")).toHaveValue("手札の理由2");
  });

  it("保存すると、その手札だけの3項目を送り、一覧を更新して、トーストで伝える", async () => {
    hand = [handCard(1), handCard(2)];
    renderHand(viewWith(2));
    const form = await openEdit("手札1");

    fireEvent.change(form.getByLabelText("タイトル"), { target: { value: "直した題" } });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    await findToast("手札を更新しました。");
    expect(writes()).toEqual([
      {
        method: "PUT",
        path: "/api/pots/pot-1/hand/hand-1",
        body: { title: "直した題", description: "手札の説明1", reason: "手札の理由1" },
      },
    ]);
    await screen.findByText("直した題");
    expect(screen.getByText("手札2")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "札を編集" })).not.toBeInTheDocument(),
    );
  });

  it("ログインユーザーでも、手札を更新する API を1回呼ぶだけで、手札置き場の API は呼ばない", async () => {
    logInAs("Taro");
    hand = [handCard(1, "card-1")];
    renderHand(viewWith(1));
    const form = await openEdit("手札1");

    fireEvent.change(form.getByLabelText("タイトル"), { target: { value: "直した題" } });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    await findToast("手札を更新しました。");
    expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual([
      "PUT /api/pots/pot-1/hand/hand-1",
    ]);
  });

  it("入力ルールに合わない札は、送らずに、項目の下に伝える", async () => {
    hand = [handCard(1)];
    renderHand(viewWith(1));
    const form = await openEdit("手札1");

    fireEvent.change(form.getByLabelText("没になった理由"), { target: { value: "  " } });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByText("没になった理由を入力してください。")).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("更新できなかったら、モーダルの中に理由を伝えて、入力を残す", async () => {
    hand = [handCard(1)];
    overrides["PUT /api/pots/pot-1/hand/hand-1"] = { status: 409 };
    renderHand(viewWith(1));
    const form = await openEdit("手札1");

    fireEvent.change(form.getByLabelText("タイトル"), { target: { value: "直した題" } });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));

    expect(await form.findByRole("alert")).toHaveTextContent(
      "鍋がすでに始まっているため、手札を変えられません。",
    );
    expect(form.getByLabelText("タイトル")).toHaveValue("直した題");
  });

  it("手札置き場の札の編集とは別に、「札を作る」は空のモーダルを開く", async () => {
    hand = [handCard(1)];
    renderHand(viewWith(1));
    await openEdit("手札1");
    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "札を編集" })).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: "札を作る" }));
    const form = within(await screen.findByRole("dialog", { name: "札を作る" }));

    expect(form.getByLabelText("タイトル")).toHaveValue("");
  });
});

describe("手札の編集の注意書き", () => {
  it("手札置き場から持ち込んだ手札には、元の札も更新されることを伝える", async () => {
    logInAs("Taro");
    hand = [handCard(1, "card-1")];
    renderHand(viewWith(1));

    fireEvent.click(await screen.findByRole("button", { name: "手札1を編集" }));

    expect(await screen.findByText(/元の札も、変えた項目だけ同じ内容に更新されます/)).toBeVisible();
  });

  it("ゲストの手札には、元の札がないので、伝えない", async () => {
    hand = [handCard(1)];
    renderHand(viewWith(1));

    fireEvent.click(await screen.findByRole("button", { name: "手札1を編集" }));

    await screen.findByRole("dialog", { name: "札を編集" });
    expect(screen.queryByText(/元の札も/)).not.toBeInTheDocument();
  });

  it("手札の更新だけ成功して失敗したときも、一覧を取り直す", async () => {
    hand = [handCard(1)];
    renderHand(viewWith(1));
    fireEvent.click(await screen.findByRole("button", { name: "手札1を編集" }));
    const form = within(await screen.findByRole("dialog", { name: "札を編集" }));
    overrides["PUT /api/pots/pot-1/hand/hand-1"] = { status: 500 };
    hand = [{ ...handCard(1), title: "サーバーでは更新済み" }];

    fireEvent.change(form.getByLabelText("タイトル"), {
      target: { value: "サーバーでは更新済み" },
    });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));
    await form.findByRole("alert");
    fireEvent.click(form.getByRole("button", { name: "キャンセル" }));

    await screen.findByText("サーバーでは更新済み");
  });
});

describe("手札のキャッシュ", () => {
  it("枚数が元に戻っても、外した札を、取り直しの前に出さない", async () => {
    hand = [handCard(1)];
    const { rerender } = renderHand(viewWith(1));
    await screen.findByText("手札1");
    hand = [];
    rerender(<MyHand view={viewWith(0)} />);
    await waitFor(() => expect(screen.queryByText("手札1")).not.toBeInTheDocument());

    hand = [handCard(2)];
    rerender(<MyHand view={viewWith(1)} />);

    expect(screen.queryByText("手札1")).not.toBeInTheDocument();
    await screen.findByText("手札2");
  });

  it("利用者が入れ替わったら、前の利用者の手札のキャッシュを出さない", async () => {
    hand = [handCard(1)];
    const { rerender } = renderHand(viewWith(1));
    await screen.findByText("手札1");
    hand = [handCard(2)];

    act(() => logInAs("Hanako"));
    rerender(<MyHand view={viewWith(1)} />);

    expect(screen.queryByText("手札1")).not.toBeInTheDocument();
    await screen.findByText("手札2");
  });

  it("編集のあと、枚数が変わらなければ、手札を取り直さない", async () => {
    hand = [handCard(1)];
    renderHand(viewWith(1));
    fireEvent.click(await screen.findByRole("button", { name: "手札1を編集" }));
    const form = within(await screen.findByRole("dialog", { name: "札を編集" }));

    fireEvent.change(form.getByLabelText("タイトル"), { target: { value: "直した題" } });
    fireEvent.click(form.getByRole("button", { name: "保存する" }));
    await findToast("手札を更新しました。");

    await screen.findByText("直した題");
    expect(
      calls.filter((call) => call.method === "GET" && call.path.endsWith("/hand")),
    ).toHaveLength(1);
  });
});
