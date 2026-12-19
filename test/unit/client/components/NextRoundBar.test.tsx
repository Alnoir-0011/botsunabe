import { renderWithPotConnection } from "@test/client/potConnection.tsx";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRoundBar } from "@/client/components/NextRoundBar.tsx";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("NextRoundBar", () => {
  it("途中のラウンドでは「次のラウンドへ」、最終ラウンドでは「結果を見る」を出す", () => {
    const middle = renderWithPotConnection(<NextRoundBar isFinal={false} />);
    expect(screen.getByRole("button", { name: "次のラウンドへ" })).toBeEnabled();
    middle.unmount();

    renderWithPotConnection(<NextRoundBar isFinal />);
    expect(screen.getByRole("button", { name: "結果を見る" })).toBeEnabled();
  });

  it("押すと、鍋の next-round を POST する", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    renderWithPotConnection(<NextRoundBar isFinal={false} />, { potId: "pot-1" });

    fireEvent.click(screen.getByRole("button", { name: "次のラウンドへ" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith("/api/pots/pot-1/next-round", { method: "POST" });
  });

  it("素早く2回押しても、送るのは1回だけ", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    renderWithPotConnection(<NextRoundBar isFinal={false} />);
    const button = screen.getByRole("button", { name: "次のラウンドへ" });

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(button).toBeDisabled();
  });

  it("失敗したら、理由を操作の近くに出し、もう一度押せるようにする", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 409 }));
    renderWithPotConnection(<NextRoundBar isFinal={false} />);

    fireEvent.click(screen.getByRole("button", { name: "次のラウンドへ" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("いまは次へ進めません");
    expect(screen.getByRole("button", { name: "次のラウンドへ" })).toBeEnabled();
  });
});
