import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { findToast } from "@test/client/toast.ts";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/client/components/Toaster.tsx";
import { WaitingScreen } from "@/client/screens/WaitingScreen.tsx";

let hostViewResponse: () => Promise<Response>;
let requestedPaths: string[];

beforeEach(() => {
  requestedPaths = [];
  hostViewResponse = async () =>
    Response.json({
      capacity: 4,
      rounds: 3,
      handSize: 3,
      drawnCards: "keep",
      role: "host",
      inviteToken: "invite-token_1",
    });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    requestedPaths.push(new URL(String(input), "http://localhost").pathname);
    return hostViewResponse();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderWaiting() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Toaster />
      <WaitingScreen potId="pot-1" />
    </QueryClientProvider>,
  );
}

function Refetch() {
  const client = useQueryClient();
  return (
    <button type="button" onClick={() => client.refetchQueries({ queryKey: ["pots"] })}>
      取り直す
    </button>
  );
}

describe("S-04 待合（参加者）", () => {
  const memberView = {
    role: "member",
    nickname: "ゲスト花子",
    hostName: "奉行太郎",
    capacity: 4,
    memberCount: 2,
  };

  it("奉行以外の参加者には、招待URLを出さず、参加したことと人数を伝える", async () => {
    hostViewResponse = async () => Response.json(memberView);
    renderWaiting();

    expect(
      await screen.findByText("奉行太郎の鍋に、「ゲスト花子」として参加しました。"),
    ).toBeInTheDocument();
    expect(screen.getByText(/2\/4人が参加しています/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "招待URL" })).not.toBeInTheDocument();
  });
});

describe("S-04 待合（招待URL）", () => {
  it("奉行に、招待URLを表示する", async () => {
    renderWaiting();

    const input = await screen.findByRole("textbox", { name: "招待URL" });

    expect(input).toHaveValue(`${window.location.origin}/join/invite-token_1`);
    expect(input).toHaveAttribute("readonly");
    expect(requestedPaths).toEqual(["/api/pots/pot-1"]);
  });

  it("開始しない鍋が30分で削除されることを、招待URLの近くに書く", async () => {
    renderWaiting();
    await screen.findByRole("textbox", { name: "招待URL" });

    expect(screen.getByText(/開始しない鍋は、30分で削除されます/)).toBeInTheDocument();
  });

  it("取り直しが一時的に失敗しても、取得済みの招待URLを消さない", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Refetch />
        <WaitingScreen potId="pot-1" />
      </QueryClientProvider>,
    );
    await screen.findByRole("textbox", { name: "招待URL" });
    hostViewResponse = async () => Response.json({ error: "x" }, { status: 500 });
    const before = requestedPaths.length;

    fireEvent.click(screen.getByRole("button", { name: "取り直す" }));
    await waitFor(() => expect(requestedPaths.length).toBe(before + 1));

    expect(screen.getByRole("textbox", { name: "招待URL" })).toHaveValue(
      `${window.location.origin}/join/invite-token_1`,
    );
  });

  it("取得済みでも、取り直しで 404 になれば、表示できない理由に切り替える", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Refetch />
        <WaitingScreen potId="pot-1" />
      </QueryClientProvider>,
    );
    await screen.findByRole("textbox", { name: "招待URL" });
    hostViewResponse = async () => Response.json({ error: "Not Found" }, { status: 404 });

    fireEvent.click(screen.getByRole("button", { name: "取り直す" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("この鍋を表示できません。");
    expect(screen.queryByRole("textbox", { name: "招待URL" })).not.toBeInTheDocument();
  });

  it("読み込み中は、読み込み中であることを伝える", () => {
    hostViewResponse = () => new Promise(() => {});
    renderWaiting();

    expect(screen.getByRole("status")).toHaveTextContent("読み込み中");
  });

  it("コピーを押すと、招待URLをクリップボードに写し、トーストで伝える", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderWaiting();
    await screen.findByRole("textbox", { name: "招待URL" });

    fireEvent.click(screen.getByRole("button", { name: "コピー" }));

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
    renderWaiting();
    await screen.findByRole("textbox", { name: "招待URL" });

    fireEvent.click(screen.getByRole("button", { name: "コピー" }));

    expect(
      await findToast("コピーできませんでした。URLを選んでコピーしてください。"),
    ).toBeInTheDocument();
  });

  it("404 なら、表示できない理由を画面内に出す", async () => {
    hostViewResponse = async () => Response.json({ error: "Not Found" }, { status: 404 });
    renderWaiting();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "この鍋を表示できません。開始されない鍋は、開いてから30分で削除されます。削除されたか、この端末は参加していません。",
    );
    expect(screen.queryByRole("textbox", { name: "招待URL" })).not.toBeInTheDocument();
  });

  it("読み込みに失敗したら、もう一度読み込める", async () => {
    hostViewResponse = async () => Response.json({ error: "x" }, { status: 500 });
    renderWaiting();
    expect(await screen.findByRole("alert")).toHaveTextContent("鍋を読み込めませんでした。");
    hostViewResponse = async () =>
      Response.json({
        capacity: 4,
        rounds: 3,
        handSize: 3,
        drawnCards: "keep",
        role: "host",
        inviteToken: "retry-token",
      });

    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));

    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "招待URL" })).toHaveValue(
        `${window.location.origin}/join/retry-token`,
      ),
    );
  });
});
