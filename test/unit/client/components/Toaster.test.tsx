import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/client/components/Toaster.tsx";
import { closeAllToasts, closeAllToastsExcept, useToast } from "@/client/lib/toast.ts";

let toast!: ReturnType<typeof useToast>;

function Harness() {
  toast = useToast();
  return <Toaster />;
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

// ロールと名前で探さないのは、aria-hidden の要素は hidden: true を付けてもアクセシブルネームが空になり、見つからないため
function closeButtons() {
  return screen.getAllByText("閉じる");
}

function closeButton() {
  return screen.getByText("閉じる");
}

describe("トースト", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    render(<Harness />);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["成功", () => toast.success("保存しました。"), "保存しました。"],
    ["情報", () => toast.info("表示名を確認してください。"), "表示名を確認してください。"],
    ["エラー", () => toast.error("保存できませんでした。"), "保存できませんでした。"],
  ])("%sのメッセージを出せる", (_kind, show, message) => {
    act(show);

    expect(closeButtons()).toHaveLength(1);
    expect(closeButton().parentElement).toHaveTextContent(message);
  });

  it("閉じるボタンで閉じられる", () => {
    act(() => toast.success("保存しました。"));

    fireEvent.click(closeButton());
    advance(1000);

    expect(screen.queryByText("保存しました。")).not.toBeInTheDocument();
  });

  it("閉じるボタンにフォーカスが当たると、通常の検索で見つかるようになる", () => {
    act(() => toast.success("保存しました。"));
    expect(screen.queryByRole("button", { name: "閉じる" })).not.toBeInTheDocument();

    act(() => closeButton().focus());

    expect(screen.getByRole("button", { name: "保存しました。を閉じる" })).toBeInTheDocument();
  });

  describe("閉じるボタンの名前", () => {
    // getByRole の name で確かめないのは、フォーカスされるまで閉じるボタンが aria-hidden で、名前が空になるため
    it.each([
      ["成功", () => toast.success("保存しました。"), "保存しました。を閉じる"],
      [
        "情報",
        () => toast.info("表示名を確認してください。"),
        "表示名を確認してください。を閉じる",
      ],
      ["エラー", () => toast.error("保存できませんでした。"), "保存できませんでした。を閉じる"],
    ])("%sは、メッセージを含む「〜を閉じる」の名前が付く", (_kind, show, expectedName) => {
      act(show);

      expect(closeButton()).toHaveAttribute("aria-label", expectedName);
    });

    it("複数のメッセージが出ているとき、閉じるボタンはメッセージごとに別の名前を持つ", () => {
      act(() => {
        toast.info("1つめ");
        toast.error("2つめ");
      });

      expect(closeButtons().map((button) => button.getAttribute("aria-label"))).toEqual([
        "1つめを閉じる",
        "2つめを閉じる",
      ]);
    });

    it("複数のメッセージが出ているとき、フォーカスした閉じるボタンを名前で見分けられる", () => {
      act(() => {
        toast.info("1つめ");
        toast.info("2つめ");
      });
      const first = screen.getByLabelText("1つめを閉じる");

      act(() => first.focus());

      expect(screen.getByRole("button", { name: "1つめを閉じる" })).toBe(first);
    });

    it("名前で選んだ閉じるボタンを押すと、そのメッセージだけが閉じる", () => {
      act(() => {
        toast.info("1つめ");
        toast.info("2つめ");
      });

      fireEvent.click(screen.getByLabelText("1つめを閉じる"));
      advance(1000);

      expect(screen.queryByText("1つめ")).not.toBeInTheDocument();
      expect(screen.getByText("2つめ")).toBeInTheDocument();
    });
  });

  it.each([
    ["成功", () => toast.success("保存しました。")],
    ["情報", () => toast.info("保存しました。")],
  ])("%sは、読む時間を置いてから自動で消える", (_kind, show) => {
    act(show);

    advance(5000);
    expect(screen.getByText("保存しました。")).toBeInTheDocument();
    advance(1500);

    expect(screen.queryByText("保存しました。")).not.toBeInTheDocument();
  });

  it("エラーは、時間がたっても自動では消えない", () => {
    act(() => toast.error("保存できませんでした。"));

    advance(10 * 60 * 1000);

    expect(closeButtons()).toHaveLength(1);
    expect(closeButton().parentElement).toHaveTextContent("保存できませんでした。");
  });

  it("エラーは、閉じるボタンで閉じられる", () => {
    act(() => toast.error("保存できませんでした。"));

    fireEvent.click(closeButton());
    advance(1000);

    expect(screen.queryByText("保存できませんでした。")).not.toBeInTheDocument();
  });

  it("エラーは alert として1つだけ伝える", () => {
    act(() => toast.error("保存できませんでした。"));

    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent("保存できませんでした。");
  });

  it.each([
    ["成功", () => toast.success("保存しました。")],
    ["情報", () => toast.info("保存しました。")],
  ])("%sは、alert にせず polite で伝える", (_kind, show) => {
    act(show);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("保存しました。").closest("[aria-live]")).toHaveAttribute(
      "aria-live",
      "polite",
    );
  });

  it("同じメッセージは、重ねずに1つにまとめる", () => {
    act(() => {
      toast.success("保存しました。");
      toast.success("保存しました。");
    });

    expect(screen.getAllByText("保存しました。")).toHaveLength(1);
    expect(closeButtons()).toHaveLength(1);
  });

  it("同じメッセージをもう一度出したら、消えるまでの時間をやり直す", () => {
    act(() => toast.success("保存しました。"));
    advance(4000);

    act(() => toast.success("保存しました。"));
    advance(4000);
    expect(screen.getByText("保存しました。")).toBeInTheDocument();
    advance(2500);

    expect(screen.queryByText("保存しました。")).not.toBeInTheDocument();
  });

  it("種類が違えば、同じ文でも別のメッセージとして出す", () => {
    act(() => {
      toast.success("確認しました。");
      toast.info("確認しました。");
    });

    expect(screen.getAllByText("確認しました。")).toHaveLength(2);
  });

  it("新しいメッセージを下に並べる", () => {
    act(() => {
      toast.info("1つめ");
      toast.info("2つめ");
    });

    expect(screen.getAllByText(/つめ$/).map((element) => element.textContent)).toEqual([
      "1つめ",
      "2つめ",
    ]);
  });

  it("同時に見えるのは3つまでで、超えた分は隠れて待つ", () => {
    act(() => {
      toast.info("1つめ");
      toast.info("2つめ");
      toast.info("3つめ");
      toast.info("4つめ");
    });

    expect(screen.getByText("1つめ")).not.toBeVisible();
    for (const text of ["2つめ", "3つめ", "4つめ"]) {
      expect(screen.getByText(text)).toBeVisible();
    }
  });

  it("隠れて待っているメッセージは、前のものが閉じると現れる", () => {
    act(() => {
      toast.info("1つめ");
      toast.info("2つめ");
      toast.info("3つめ");
      toast.info("4つめ");
    });

    fireEvent.click(closeButtons()[1] as HTMLElement);
    advance(1000);

    expect(screen.getByText("1つめ")).toBeVisible();
  });

  it("すべてのメッセージを一度に消せる", () => {
    act(() => {
      toast.success("保存しました。");
      toast.error("保存できませんでした。");
    });

    act(() => closeAllToasts());
    advance(1000);

    expect(screen.queryByText("保存しました。")).not.toBeInTheDocument();
    expect(screen.queryByText("保存できませんでした。")).not.toBeInTheDocument();
  });

  describe("指定した1件を除いて、すべてのメッセージを消す", () => {
    it("種類と文言が一致する1件だけを残し、ほかの種類のメッセージを閉じる", () => {
      act(() => {
        toast.success("保存しました。");
        toast.info("表示名を確認してください。");
        toast.error("保存できませんでした。");
      });

      act(() => closeAllToastsExcept("success", "保存しました。"));
      advance(1000);

      expect(screen.getByText("保存しました。")).toBeInTheDocument();
      expect(screen.queryByText("表示名を確認してください。")).not.toBeInTheDocument();
      expect(screen.queryByText("保存できませんでした。")).not.toBeInTheDocument();
    });

    it("同じ種類でも、文言が違うメッセージは閉じる", () => {
      act(() => {
        toast.success("保存しました。");
        toast.success("ログアウトしました。");
      });

      act(() => closeAllToastsExcept("success", "ログアウトしました。"));
      advance(1000);

      expect(screen.queryByText("保存しました。")).not.toBeInTheDocument();
      expect(screen.getByText("ログアウトしました。")).toBeInTheDocument();
    });

    it("除外したメッセージが出ていなくても、例外にならず、全部閉じる", () => {
      act(() => {
        toast.info("表示名を確認してください。");
        toast.error("保存できませんでした。");
      });

      expect(() => act(() => closeAllToastsExcept("success", "保存しました。"))).not.toThrow();
      advance(1000);

      expect(screen.queryByText("表示名を確認してください。")).not.toBeInTheDocument();
      expect(screen.queryByText("保存できませんでした。")).not.toBeInTheDocument();
    });

    it("除外と同じ文言でも、種類が違えば閉じる", () => {
      act(() => {
        toast.success("確認しました。");
        toast.error("確認しました。");
      });

      act(() => closeAllToastsExcept("success", "確認しました。"));
      advance(1000);

      expect(screen.getAllByText("確認しました。")).toHaveLength(1);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  it("メッセージの領域には、日本語のラベル「通知」が付く", () => {
    act(() => toast.success("保存しました。"));

    expect(screen.getByRole("region", { name: "通知" })).toBeInTheDocument();
  });

  it("F6 キーで、メッセージの領域へフォーカスが移る", () => {
    act(() => toast.success("保存しました。"));

    act(() => {
      fireEvent.keyDown(document, { key: "F6" });
    });

    expect(screen.getByRole("region", { name: "通知" })).toBe(document.activeElement);
  });

  describe("同じメッセージの出し直し", () => {
    // 閉じるボタンで見分けるのは、メッセージ1つにつき1つだけあり、エラーの alert のような重複した読み上げ用の要素に影響されないため
    it.each([
      ["成功", () => toast.success("保存しました。")],
      ["エラー", () => toast.error("保存できませんでした。")],
    ])("%sを表示中にもう一度出しても、1つのまま重ならない", (_kind, show) => {
      act(show);

      act(show);
      advance(1000);

      expect(closeButtons()).toHaveLength(1);
    });

    it.each([
      ["成功", () => toast.success("保存しました。")],
      ["エラー", () => toast.error("保存できませんでした。")],
    ])("%sを表示中にもう一度出すと、以前の要素が外れて新しい要素に変わる", (_kind, show) => {
      act(show);
      const before = closeButton();

      act(show);
      advance(1000);

      expect(before.isConnected).toBe(false);
      expect(closeButton().isConnected).toBe(true);
      expect(closeButton()).not.toBe(before);
    });

    it("成功を出し直しても、最初の出現から6秒の時点では消えない", () => {
      act(() => toast.success("保存しました。"));
      advance(5000);

      act(() => toast.success("保存しました。"));
      advance(2000);

      expect(screen.getByText("保存しました。")).toBeInTheDocument();
    });

    it("成功を出し直したら、出し直した時点から6秒近くたつまで消えない", () => {
      act(() => toast.success("保存しました。"));
      advance(5000);

      act(() => toast.success("保存しました。"));
      advance(5500);

      expect(screen.getByText("保存しました。")).toBeInTheDocument();
    });

    it("文言が違うメッセージは、片方を出し直しても影響を受けずに並んで出る", () => {
      act(() => {
        toast.info("1つめ");
        toast.info("2つめ");
      });
      const other = screen.getByText("2つめ");

      act(() => toast.info("1つめ"));
      advance(1000);

      expect(screen.getAllByText("1つめ")).toHaveLength(1);
      expect(screen.getAllByText("2つめ")).toHaveLength(1);
      expect(other.isConnected).toBe(true);
    });

    it("種類が違うメッセージは、同じ文言でも片方を出し直しても影響を受けずに並んで出る", () => {
      act(() => {
        toast.success("確認しました。");
        toast.error("確認しました。");
      });
      const errorToast = screen.getByRole("alert");

      act(() => toast.success("確認しました。"));
      advance(1000);

      expect(closeButtons()).toHaveLength(2);
      expect(screen.getByRole("alert")).toBe(errorToast);
      expect(errorToast.isConnected).toBe(true);
    });

    // 要素が入れ替わったことだけで確かめないのは、key の変化だけでも成り立ち、close を経由した作り直しと区別できないため。並びと上限の扱いで確かめる
    it("出し直したメッセージは、最も新しいものとして一番下に並ぶ", () => {
      act(() => {
        toast.info("1つめ");
        toast.info("2つめ");
      });

      act(() => toast.info("1つめ"));
      advance(1000);

      expect(screen.getAllByText(/つめ$/).map((element) => element.textContent)).toEqual([
        "2つめ",
        "1つめ",
      ]);
    });

    it("上限を超えて隠れていたメッセージを出し直すと、見えるようになる", () => {
      act(() => {
        toast.info("1つめ");
        toast.info("2つめ");
        toast.info("3つめ");
        toast.info("4つめ");
      });
      expect(screen.getByText("1つめ")).not.toBeVisible();

      act(() => toast.info("1つめ"));
      advance(1000);

      expect(screen.getByText("1つめ")).toBeVisible();
    });

    it.each([
      ["成功", () => toast.success("保存しました。")],
      ["エラー", () => toast.error("保存できませんでした。")],
    ])("%sを閉じたあとにもう一度出すと、通常どおり出る", (_kind, show) => {
      act(show);
      fireEvent.click(closeButton());
      advance(1000);
      expect(screen.queryByText(/。$/)).not.toBeInTheDocument();

      act(show);

      expect(closeButtons()).toHaveLength(1);
    });
  });
});
