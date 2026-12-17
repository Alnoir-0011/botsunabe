import { renderWithPotConnection } from "@test/client/potConnection.tsx";
import { findToast } from "@test/client/toast.ts";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/client/components/Toaster.tsx";
import { WaitingScreen } from "@/client/screens/WaitingScreen.tsx";
import type { HostView, MemberView, PotMemberView } from "@/shared/pot-view.ts";

const member = (overrides: Partial<PotMemberView> & Pick<PotMemberView, "seat" | "nickname">) =>
  ({ isHost: false, isMe: false, handCount: 0, ...overrides }) satisfies PotMemberView;

const hostView: HostView = {
  role: "host",
  capacity: 4,
  rounds: 3,
  handSize: 3,
  drawnCards: "keep",
  inviteToken: "invite-token_1",
  members: [member({ seat: 0, nickname: "奉行太郎", isHost: true, isMe: true })],
};

const memberView: MemberView = {
  role: "member",
  capacity: 4,
  handSize: 3,
  members: [
    member({ seat: 0, nickname: "奉行太郎", isHost: true }),
    member({ seat: 1, nickname: "ゲスト花子", isMe: true, handCount: 2 }),
  ],
};

function renderWaiting(connection: Parameters<typeof renderWithPotConnection>[1]) {
  renderWithPotConnection(
    <>
      <Toaster />
      <WaitingScreen />
    </>,
    connection,
  );
}

// 手札の取得を差し替えるのは、実際の通信が失敗して、手札の読み込みの失敗が画面に出るため
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ hand: [] })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("S-04 待合（参加者の一覧）", () => {
  it("参加者を、名前と手札の枚数つきで出す。自分は「あなた」と呼ぶ", () => {
    renderWaiting({ view: memberView });

    const items = within(screen.getByRole("list", { name: "参加者" })).getAllByRole("listitem");

    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("奉行太郎（奉行）0 / 3枚");
    expect(items[1]).toHaveTextContent("あなた2 / 3枚");
  });

  it("自分が奉行のときは、「あなた（奉行）」と出す", () => {
    renderWaiting({ view: hostView });

    expect(
      within(screen.getByRole("list", { name: "参加者" })).getByRole("listitem"),
    ).toHaveTextContent("あなた（奉行）0 / 3枚");
  });

  it("参加者の頭文字を、席の丸い印に出す", () => {
    renderWaiting({ view: memberView });

    const items = within(screen.getByRole("list", { name: "参加者" })).getAllByRole("listitem");

    expect(items[0]).toHaveTextContent(/^奉/);
    expect(items[1]).toHaveTextContent(/^ゲ/);
  });

  it("自分を下に、ほかの人を上に並べる", () => {
    renderWaiting({ view: memberView });

    const positions = within(screen.getByRole("list", { name: "参加者" }))
      .getAllByRole("listitem")
      .map((item) => item.getAttribute("data-position"));

    expect(positions).toEqual(["top", "bottom"]);
  });

  it("参加している人数と定員を出す", () => {
    renderWaiting({ view: memberView });

    expect(screen.getByText("2 / 4人")).toBeInTheDocument();
  });

  it("自分の手札の枚数を出す", () => {
    renderWaiting({ view: memberView });

    expect(screen.getByText("自分の手札 2 / 3枚")).toBeInTheDocument();
  });

  it("人数の表示は、変わったときにスクリーンリーダーへ伝わるようにする", () => {
    renderWaiting({ view: memberView });

    expect(screen.getByText("2 / 4人")).toHaveAttribute("aria-live", "polite");
  });

  it("定員がそろい、全員の手札がそろったら、そろったことを伝える", () => {
    renderWaiting({
      view: {
        ...memberView,
        capacity: 2,
        members: memberView.members.map((each) => ({ ...each, handCount: 3 })),
      },
    });

    expect(screen.getByText("2 / 2人、手札がそろいました")).toBeInTheDocument();
  });

  it("手札がそろっていない人がいる間は、そろったと伝えない", () => {
    renderWaiting({ view: { ...memberView, capacity: 2 } });

    expect(screen.queryByText(/手札がそろいました/)).not.toBeInTheDocument();
  });

  it("人数が定員に届かないときは、手札がそろっていても、そろったと伝えない", () => {
    renderWaiting({
      view: {
        ...memberView,
        members: memberView.members.map((each) => ({ ...each, handCount: 3 })),
      },
    });

    expect(screen.queryByText(/手札がそろいました/)).not.toBeInTheDocument();
  });
});

describe("S-04 待合（手札の持ち込み）", () => {
  it("手札の持ち込み（札を作る）を、自分の手札の下に出す", async () => {
    renderWaiting({ view: memberView });

    expect(await screen.findByRole("button", { name: "札を作る" })).toBeEnabled();
  });
});

describe("S-04 待合（奉行にだけ見えるもの）", () => {
  it("奉行以外の参加者には、招待URLも、コピーも、開始のボタンも出さない", () => {
    renderWaiting({ view: memberView });

    expect(screen.queryByRole("textbox", { name: "招待URL" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "招待URLをコピー" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "開始" })).not.toBeInTheDocument();
  });

  it("奉行に、招待URLを表示する", () => {
    renderWaiting({ view: hostView });

    const input = screen.getByRole("textbox", { name: "招待URL" });

    expect(input).toHaveValue(`${window.location.origin}/join/invite-token_1`);
    expect(input).toHaveAttribute("readonly");
  });

  it("奉行に、押せない状態の開始のボタンを出す", () => {
    renderWaiting({ view: hostView });

    expect(screen.getByRole("button", { name: "開始" })).toBeDisabled();
  });

  it("開始しない鍋が30分で削除されることを、招待URLの近くに書く", () => {
    renderWaiting({ view: hostView });

    expect(screen.getByText(/開始しない鍋は、30分で削除されます/)).toBeInTheDocument();
  });

  it("コピーを押すと、招待URLをクリップボードに写し、トーストで伝える", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderWaiting({ view: hostView });

    fireEvent.click(screen.getByRole("button", { name: "招待URLをコピー" }));

    expect(await findToast("招待URLをコピーしました。")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/join/invite-token_1`);
  });

  it("コピーできなかったら、エラーのトーストで伝える", async () => {
    vi.stubGlobal("navigator", {
      clipboard: {
        writeText: async () => {
          throw new DOMException("denied", "NotAllowedError");
        },
      },
    });
    renderWaiting({ view: hostView });

    fireEvent.click(screen.getByRole("button", { name: "招待URLをコピー" }));

    expect(
      await findToast("コピーできませんでした。URLを選んでコピーしてください。"),
    ).toBeInTheDocument();
  });
});

describe("S-04 待合（接続の状態）", () => {
  it("初めての接続の間は、読み込み中であることを伝える", () => {
    renderWaiting({ status: "connecting" });

    expect(screen.getByRole("status")).toHaveTextContent("読み込み中");
  });

  it("状態を受け取る前に切れたら、再接続していることを伝える", () => {
    renderWaiting({ status: "reconnecting" });

    expect(screen.getByRole("status")).toHaveTextContent("再接続しています");
  });

  it("受け取った状態は、切れている間も残し、再接続していることを添える", () => {
    renderWaiting({ status: "reconnecting", view: hostView });

    expect(screen.getByRole("status")).toHaveTextContent("接続が切れました。再接続しています");
    expect(screen.getByRole("textbox", { name: "招待URL" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "参加者" })).toBeInTheDocument();
  });

  it("つながっている間は、接続の状態を出さない", () => {
    renderWaiting({ status: "open", view: hostView });

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("鍋がなければ、表示できない理由を画面内に出し、受け取っていた状態は消す", () => {
    renderWaiting({ status: "gone", view: hostView });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "この鍋を表示できません。開始されない鍋は、開いてから30分で削除されます。削除されたか、この端末は参加していません。",
    );
    expect(screen.queryByRole("textbox", { name: "招待URL" })).not.toBeInTheDocument();
  });

  it("もう一度読み込むを押すと、接続をやり直す", () => {
    const retry = vi.fn();
    renderWaiting({ status: "gone", retry });

    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));

    expect(retry).toHaveBeenCalledOnce();
  });
});
