import { createMemoryHistory } from "@tanstack/react-router";
import {
  failSessionCheck,
  finishSessionCheckLoggedOut,
  keepSessionPending,
  logInAs,
} from "@test/client/authClient.ts";
import { findToast, toastRegion } from "@test/client/toast.ts";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/client/App.tsx";
import { toastManager } from "@/client/lib/toast.ts";
import { createAppRouter } from "@/client/router.ts";

const successMessage = "ログインしました。";
const genericMessage = "ログインできませんでした。もう一度お試しください。";
const notLinkedMessage =
  "このメールアドレスは、別の方法で登録されています。前回と同じ方法でログインしてください。";

// /join/example を開くとき、招待の取得を終わらせないのは、取得の失敗の表示が、ここで確かめる role="alert" と混ざるため
beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// 未ログインの確認に保護対象の経路（/ や /settings）を使わないのは、/login へ移り、検索パラメーターが変わるため
async function renderAt(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(<App router={router} />);
  await screen.findByRole("banner");
  return router;
}

// 待つ対象がなく、すぐ「出ない」を確かめるだけにしないのは、navigate や toast があとから走る実装を見逃すため
async function letLateEffectsRun() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
}

// 表示名が出るのを待たずに確かめないのは、ログイン中のセッションが画面に反映される前だと、トーストを出す実装でも「出ない」が成り立つため
async function settleLoggedInAsTaro() {
  await waitFor(() => expect(screen.getByRole("banner")).toHaveTextContent("Taro"));
  await letLateEffectsRun();
}

describe("ログイン失敗（?error=）", () => {
  describe("ログイン失敗のトースト", () => {
    it("失敗して戻ってきたら、そのことをトーストで伝える", async () => {
      await renderAt("/join/example?error=state_mismatch");

      expect(await findToast(genericMessage)).toBeInTheDocument();
    });

    it("同じメールが別の方法で登録されていたら、前回の方法を促すトーストを出す", async () => {
      await renderAt("/join/example?error=account_not_linked");

      expect(await findToast(notLinkedMessage)).toBeInTheDocument();
    });

    it("エラーのコードは、画面に出さない", async () => {
      await renderAt("/join/example?error=state_mismatch");
      await findToast(genericMessage);

      expect(document.body).not.toHaveTextContent("state_mismatch");
    });

    it("参加の画面以外の経路（鍋の部屋）でも、トーストで伝える", async () => {
      await renderAt("/pots/example?error=state_mismatch");

      expect(await findToast(genericMessage)).toBeInTheDocument();
    });

    it("トーストを出したら、履歴を残さずに URL の error を消す", async () => {
      const router = await renderAt("/join/example?error=state_mismatch");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(router.history.length).toBe(1);
    });

    it("トーストを出したら、error だけを消して、ほかの検索パラメーターは残す", async () => {
      const router = await renderAt("/join/example?welcome=true&error=state_mismatch");

      await waitFor(() => expect(router.state.location.searchStr).toBe("?welcome=true"));
      expect(await findToast(genericMessage)).toBeInTheDocument();
    });

    it("URL の error を消したあとも、トーストは残す", async () => {
      const router = await renderAt("/join/example?error=state_mismatch");
      await findToast(genericMessage);

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));

      expect(await findToast(genericMessage)).toBeInTheDocument();
    });

    it("別の画面へ移動しても、トーストは残す", async () => {
      const router = await renderAt("/join/example?error=state_mismatch");
      await findToast(genericMessage);
      await waitFor(() => expect(router.state.location.searchStr).toBe(""));

      await act(() => router.navigate({ to: "/pots/$potId", params: { potId: "example" } }));

      expect(await findToast(genericMessage)).toBeInTheDocument();
    });

    it("同じエラーでもう一度戻ってきても、トーストは1つのまま", async () => {
      const router = await renderAt("/join/example?error=state_mismatch");
      await findToast(genericMessage);
      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      const resolved = new Promise<void>((resolve) => {
        const unsubscribe = router.subscribe("onResolved", () => {
          unsubscribe();
          resolve();
        });
      });

      act(() => router.history.push("/join/example?error=state_mismatch"));
      await resolved;
      await waitFor(() => expect(router.state.location.searchStr).toBe(""));

      expect(within(toastRegion()).getAllByText(genericMessage)).toHaveLength(1);
    });

    it("ログイン中になったら、トーストを閉じる", async () => {
      await renderAt("/join/example?error=state_mismatch");
      await findToast(genericMessage);

      act(() => logInAs("Taro"));

      await waitFor(() => expect(screen.queryByText(genericMessage)).not.toBeInTheDocument());
    });

    it("error がなければ、トーストを出さない", async () => {
      await renderAt("/join/example");
      await letLateEffectsRun();

      expect(screen.queryByText(genericMessage)).not.toBeInTheDocument();
      expect(screen.queryByText(notLinkedMessage)).not.toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  describe("ログイン失敗の error が数値・真偽値・null に読める値のとき", () => {
    it.each(["123", "true", "null"])("?error=%s でも、失敗のトーストを出す", async (value) => {
      await renderAt(`/join/example?error=${value}`);

      expect(await findToast(genericMessage)).toBeInTheDocument();
    });

    it.each(["123", "true", "null"])("?error=%s でも、URL の error を消す", async (value) => {
      const router = await renderAt(`/join/example?error=${value}`);

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });

    it("?error=123 でも、ほかの検索パラメーターは残す", async () => {
      const router = await renderAt("/join/example?welcome=true&error=123");

      await waitFor(() => expect(router.state.location.searchStr).toBe("?welcome=true"));
    });
  });

  describe("ログイン失敗の error と error_description が、オブジェクトや配列に読める値のとき", () => {
    const errorScreenTitle = "エラーが起きました";
    const crafted = [
      ["error がオブジェクト", `/join/example?error=${encodeURIComponent('{"toString":1}')}`],
      ["error が配列", `/join/example?error=${encodeURIComponent('[{"toString":0}]')}`],
      [
        "error_description が配列",
        `/join/example?error=state_mismatch&error_description=${encodeURIComponent('[{"toString":0}]')}`,
      ],
      [
        "error_description がオブジェクト",
        `/join/example?error=state_mismatch&error_description=${encodeURIComponent('{"toString":1}')}`,
      ],
    ] as const;

    it.each(crafted)("%sでも、画面全体をエラーにしない", async (_name, path) => {
      const router = await renderAt(path);
      await waitFor(() => expect(router.state.location.searchStr).toBe(""));

      expect(screen.queryByText(errorScreenTitle)).not.toBeInTheDocument();
    });

    it.each(crafted)("%sでも、失敗のトーストを出す", async (_name, path) => {
      await renderAt(path);

      expect(await findToast(genericMessage)).toBeInTheDocument();
    });

    it.each(crafted)("%sでも、URL の error と error_description を消す", async (_name, path) => {
      const router = await renderAt(path);

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });
  });

  describe("ログイン失敗の error_description", () => {
    it("error と一緒に URL から消す", async () => {
      const router = await renderAt("/join/example?error=access_denied&error_description=xxx");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });

    it("数値に読める値でも、URL から消す", async () => {
      const router = await renderAt("/join/example?error=access_denied&error_description=123");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });

    it("ほかの検索パラメーターは残す", async () => {
      const router = await renderAt("/join/example?welcome=true&error=x&error_description=y");

      await waitFor(() => expect(router.state.location.searchStr).toBe("?welcome=true"));
    });

    it("消したあとも、失敗のトーストは出す", async () => {
      await renderAt("/join/example?error=access_denied&error_description=xxx");

      expect(await findToast(genericMessage)).toBeInTheDocument();
    });
  });

  describe("ログイン中に error つきで開いたとき", () => {
    it("失敗のトーストを出さない", async () => {
      logInAs("Taro");
      const router = await renderAt("/?error=state_mismatch");
      await waitFor(() => expect(router.state.location.searchStr).toBe(""));

      expect(screen.queryByText(genericMessage)).not.toBeInTheDocument();
    });

    it("account_not_linked でも、失敗のトーストを出さない", async () => {
      logInAs("Taro");
      const router = await renderAt("/?error=account_not_linked");
      await waitFor(() => expect(router.state.location.searchStr).toBe(""));

      expect(screen.queryByText(notLinkedMessage)).not.toBeInTheDocument();
    });

    it("URL の error を消す", async () => {
      logInAs("Taro");

      const router = await renderAt("/history?error=state_mismatch");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });

    it("履歴を残さずに、URL の error を消す", async () => {
      logInAs("Taro");

      const router = await renderAt("/?error=state_mismatch");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(router.history.length).toBe(1);
    });

    it("URL の error_description も消す", async () => {
      logInAs("Taro");

      const router = await renderAt("/?error=access_denied&error_description=xxx");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });

    it("ほかの検索パラメーターは残す", async () => {
      logInAs("Taro");

      const router = await renderAt("/settings?welcome=true&error=x&error_description=y");

      await waitFor(() => expect(router.state.location.searchStr).toBe("?welcome=true"));
    });

    it("error が数値に読める値でも、失敗のトーストを出さずに URL から消す", async () => {
      logInAs("Taro");

      const router = await renderAt("/?error=123");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(screen.queryByText(genericMessage)).not.toBeInTheDocument();
    });

    describe("失敗のトーストを、出してから閉じるのではなく、そもそも出さない", () => {
      // 画面だけで確かめないのは、出した直後に閉じる実装と区別できないため。トーストの管理への登録を見張る
      // vi.restoreAllMocks で戻さないのは、偽の authClient の vi.fn にも影響しうるため
      let addSpy: ReturnType<typeof spyOnAdd>;

      function spyOnAdd() {
        return vi.spyOn(toastManager, "add");
      }

      function errorToastsAdded() {
        return addSpy.mock.calls.filter(([options]) => options.type === "error");
      }

      beforeEach(() => {
        addSpy = spyOnAdd();
      });

      afterEach(() => {
        addSpy.mockRestore();
      });

      it.each([
        ["汎用の失敗", "state_mismatch"],
        ["別の方法で登録済み", "account_not_linked"],
      ])("%s（?error=%s）は、トーストの管理に登録しない", async (_name, code) => {
        logInAs("Taro");
        const router = await renderAt(`/?error=${code}`);

        await waitFor(() => expect(router.state.location.searchStr).toBe(""));

        expect(errorToastsAdded()).toEqual([]);
      });
    });
  });

  describe("セッションの確認中に error つきで開いたとき", () => {
    it("確認が済むまで、失敗のトーストを出さない", async () => {
      keepSessionPending();

      await renderAt("/join/example?error=state_mismatch");
      await letLateEffectsRun();

      expect(screen.queryByText(genericMessage)).not.toBeInTheDocument();
    });

    it("あとでログインと分かったら、失敗のトーストを出さない", async () => {
      keepSessionPending();
      const router = await renderAt("/join/example?error=state_mismatch");

      act(() => logInAs("Taro"));

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(screen.queryByText(genericMessage)).not.toBeInTheDocument();
    });

    it("あとでログインと分かったら、URL の error と error_description を消す", async () => {
      keepSessionPending();
      const router = await renderAt("/join/example?error=access_denied&error_description=xxx");

      act(() => logInAs("Taro"));

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });

    it("あとで未ログインと分かったら、失敗のトーストを出す", async () => {
      keepSessionPending();
      await renderAt("/join/example?error=state_mismatch");

      act(() => finishSessionCheckLoggedOut());

      expect(await findToast(genericMessage)).toBeInTheDocument();
    });

    it("あとで未ログインと分かったら、URL の error と error_description を消す", async () => {
      keepSessionPending();
      const router = await renderAt("/join/example?error=access_denied&error_description=xxx");

      act(() => finishSessionCheckLoggedOut());

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });
  });

  describe("未ログインで出した失敗のトーストと、あとからのログイン", () => {
    it("別のタブなどでログイン中になったら、失敗のトーストを閉じる", async () => {
      await renderAt("/join/example?error=access_denied&error_description=xxx");
      await findToast(genericMessage);

      act(() => logInAs("Taro"));

      await waitFor(() => expect(screen.queryByText(genericMessage)).not.toBeInTheDocument());
    });

    it("そのとき出ていたほかのトーストは、閉じない", async () => {
      await renderAt("/join/example?error=state_mismatch");
      await findToast(genericMessage);
      act(() => {
        toastManager.add({
          id: "info:別の通知",
          type: "info",
          description: "別の通知",
          timeout: 0,
        });
      });
      await findToast("別の通知");

      act(() => logInAs("Taro"));

      await waitFor(() => expect(screen.queryByText(genericMessage)).not.toBeInTheDocument());
      expect(await findToast("別の通知")).toBeInTheDocument();
    });
  });

  describe("error と login=success が同時にあるとき", () => {
    it("未ログインなら、失敗のトーストだけを出す", async () => {
      const router = await renderAt("/join/example?error=state_mismatch&login=success");
      await waitFor(() => expect(router.state.location.searchStr).toBe(""));

      expect(await findToast(genericMessage)).toBeInTheDocument();
      expect(screen.queryByText(successMessage)).not.toBeInTheDocument();
    });

    it("ログイン中なら、どちらのトーストも出さない", async () => {
      logInAs("Taro");
      const router = await renderAt("/?error=state_mismatch&login=success");
      await waitFor(() => expect(router.state.location.searchStr).toBe(""));

      expect(screen.queryByText(genericMessage)).not.toBeInTheDocument();
      expect(screen.queryByText(successMessage)).not.toBeInTheDocument();
    });

    it.each([
      ["未ログイン", () => undefined],
      ["ログイン中", () => logInAs("Taro")],
    ])("%sでも、error と login の両方を URL から消す", async (_state, setUp) => {
      setUp();

      const router = await renderAt("/join/example?error=state_mismatch&login=success");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });

    it.each([
      ["未ログイン", () => undefined],
      ["ログイン中", () => logInAs("Taro")],
    ])(
      "%sでも、error_description と login も含めて消し、ほかの検索パラメーターは残す",
      async (_state, setUp) => {
        setUp();

        const router = await renderAt(
          "/join/example?welcome=true&error=x&error_description=y&login=success",
        );

        await waitFor(() => expect(router.state.location.searchStr).toBe("?welcome=true"));
      },
    );

    it("URL を消しても、履歴を残さない", async () => {
      const router = await renderAt("/join/example?error=state_mismatch&login=success");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(router.history.length).toBe(1);
    });

    it("セッションの確認中に開き、あとでログインと分かったら、どちらのトーストも出さずに URL から消す", async () => {
      keepSessionPending();
      const router = await renderAt("/join/example?error=state_mismatch&login=success");

      act(() => logInAs("Taro"));

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(screen.queryByText(genericMessage)).not.toBeInTheDocument();
      expect(screen.queryByText(successMessage)).not.toBeInTheDocument();
    });

    it("セッションの確認中に開き、あとで未ログインと分かったら、失敗のトーストだけを出して URL から消す", async () => {
      keepSessionPending();
      const router = await renderAt("/join/example?error=state_mismatch&login=success");

      act(() => finishSessionCheckLoggedOut());

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(await findToast(genericMessage)).toBeInTheDocument();
      expect(screen.queryByText(successMessage)).not.toBeInTheDocument();
    });
  });
});

describe("ログイン成功（login=success）", () => {
  describe("ログイン成功のトースト", () => {
    it("ログイン中に目印つきで開くと、成功のトーストを出す", async () => {
      logInAs("Taro");

      await renderAt("/?login=success");

      expect(await findToast(successMessage)).toBeInTheDocument();
    });

    it("トーストを出したら、履歴を残さずに URL の login を消す", async () => {
      logInAs("Taro");

      const router = await renderAt("/?login=success");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(router.history.length).toBe(1);
    });

    it("未ログインでセッションの確認が済んでいたら、トーストを出さない", async () => {
      const router = await renderAt("/join/example?login=success");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(screen.queryByText(successMessage)).not.toBeInTheDocument();
    });

    it("未ログインでセッションの確認が済んでいたら、URL の login を消す", async () => {
      const router = await renderAt("/pots/example?login=success");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });

    it("セッションの確認中に開き、あとでログインと分かったら、成功のトーストを出す", async () => {
      keepSessionPending();
      await renderAt("/join/example?login=success");

      act(() => logInAs("Taro"));

      expect(await findToast(successMessage)).toBeInTheDocument();
    });

    it("セッションの確認中に開き、あとでログインと分かったら、URL の login を消す", async () => {
      keepSessionPending();
      const router = await renderAt("/join/example?login=success");

      act(() => logInAs("Taro"));

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });

    it("セッションの確認中に開き、あとで未ログインと分かったら、トーストを出さない", async () => {
      keepSessionPending();
      const router = await renderAt("/join/example?login=success");

      act(() => finishSessionCheckLoggedOut());

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(screen.queryByText(successMessage)).not.toBeInTheDocument();
    });

    it("セッションの確認中に開き、あとで未ログインと分かったら、URL の login を消す", async () => {
      keepSessionPending();
      const router = await renderAt("/pots/example?login=success");

      act(() => finishSessionCheckLoggedOut());

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });

    it("目印を捨てたあとに、あとからログインしても、トーストを出さない", async () => {
      const router = await renderAt("/join/example?login=success");
      await waitFor(() => expect(router.state.location.searchStr).toBe(""));

      act(() => logInAs("Taro"));
      await settleLoggedInAsTaro();

      expect(screen.queryByText(successMessage)).not.toBeInTheDocument();
    });

    it("login のほかの検索パラメーターは残し、login だけを消す", async () => {
      logInAs("Taro");

      const router = await renderAt("/settings?welcome=true&login=success");

      await waitFor(() => expect(router.state.location.searchStr).toBe("?welcome=true"));
    });

    it("login のほかの検索パラメーターがあっても、成功のトーストを出す", async () => {
      logInAs("Taro");

      await renderAt("/settings?welcome=true&login=success");

      expect(await findToast(successMessage)).toBeInTheDocument();
    });

    it("手札置き場以外の経路でも、成功のトーストを出す", async () => {
      logInAs("Taro");

      await renderAt("/history?login=success");

      expect(await findToast(successMessage)).toBeInTheDocument();
    });

    it("success 以外の値では、トーストを出さない", async () => {
      logInAs("Taro");

      await renderAt("/?login=failure");
      await settleLoggedInAsTaro();

      expect(screen.queryByText(successMessage)).not.toBeInTheDocument();
    });

    it("success 以外の値が 1 のときも、トーストを出さない", async () => {
      logInAs("Taro");

      await renderAt("/settings?welcome=true&login=1");
      await settleLoggedInAsTaro();

      expect(screen.queryByText(successMessage)).not.toBeInTheDocument();
    });

    it("同じ目印でもう一度開いても、トーストは1つのまま", async () => {
      logInAs("Taro");
      const router = await renderAt("/?login=success");
      await findToast(successMessage);
      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      const resolved = new Promise<void>((resolve) => {
        const unsubscribe = router.subscribe("onResolved", () => {
          unsubscribe();
          resolve();
        });
      });

      act(() => router.history.push("/?login=success"));
      await resolved;
      await waitFor(() => expect(router.state.location.searchStr).toBe(""));

      expect(within(toastRegion()).getAllByText(successMessage)).toHaveLength(1);
    });

    it("目印を消したあとに、トーストを閉じて別の画面へ移動しても、再び出さない", async () => {
      logInAs("Taro");
      const router = await renderAt("/?login=success");
      await findToast(successMessage);
      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      fireEvent.click(within(toastRegion()).getByText("閉じる"));
      await waitFor(() => expect(screen.queryByText(successMessage)).not.toBeInTheDocument());

      await act(() => router.navigate({ to: "/settings" }));

      expect(screen.queryByText(successMessage)).not.toBeInTheDocument();
    });
  });
});

describe("セッションの取得に失敗しているとき", () => {
  describe("login=success で開いたとき", () => {
    it("成功のトーストを出さない", async () => {
      failSessionCheck();
      await renderAt("/join/example?login=success");

      await letLateEffectsRun();

      expect(screen.queryByText(successMessage)).not.toBeInTheDocument();
    });

    it("URL の login を消さない", async () => {
      failSessionCheck();
      const router = await renderAt("/join/example?login=success");

      await letLateEffectsRun();

      expect(router.state.location.searchStr).toBe("?login=success");
    });

    it("あとで再取得に成功してログイン中になったら、成功のトーストを出す", async () => {
      failSessionCheck();
      await renderAt("/join/example?login=success");
      await letLateEffectsRun();

      act(() => logInAs("Taro"));

      expect(await findToast(successMessage)).toBeInTheDocument();
    });

    it("あとで再取得に成功してログイン中になったら、URL の login を消す", async () => {
      failSessionCheck();
      const router = await renderAt("/join/example?login=success");
      await letLateEffectsRun();

      act(() => logInAs("Taro"));

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });
  });

  describe("error つきで開いたとき", () => {
    it("失敗のトーストを出さない", async () => {
      failSessionCheck();
      await renderAt("/join/example?error=state_mismatch");

      await letLateEffectsRun();

      expect(screen.queryByText(genericMessage)).not.toBeInTheDocument();
    });

    it("URL の error を消さない", async () => {
      failSessionCheck();
      const router = await renderAt("/join/example?error=state_mismatch");

      await letLateEffectsRun();

      expect(router.state.location.searchStr).toBe("?error=state_mismatch");
    });

    it("URL の error_description を消さない", async () => {
      failSessionCheck();
      const router = await renderAt("/join/example?error=access_denied&error_description=xxx");

      await letLateEffectsRun();

      expect(router.state.location.searchStr).toBe("?error=access_denied&error_description=xxx");
    });

    it("あとで再取得に成功して未ログインと分かったら、失敗のトーストを出す", async () => {
      failSessionCheck();
      await renderAt("/join/example?error=state_mismatch");
      await letLateEffectsRun();

      act(() => finishSessionCheckLoggedOut());

      expect(await findToast(genericMessage)).toBeInTheDocument();
    });

    it("あとで再取得に成功して未ログインと分かったら、URL の error を消す", async () => {
      failSessionCheck();
      const router = await renderAt("/join/example?error=state_mismatch");
      await letLateEffectsRun();

      act(() => finishSessionCheckLoggedOut());

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
    });

    it("あとで再取得に成功してログイン中と分かったら、失敗のトーストを出さずに URL から消す", async () => {
      failSessionCheck();
      const router = await renderAt("/join/example?error=state_mismatch");
      await letLateEffectsRun();

      act(() => logInAs("Taro"));

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(screen.queryByText(genericMessage)).not.toBeInTheDocument();
    });
  });
});

describe("URL にフラグメント（#）があるとき", () => {
  // フラグメントは href で確かめる。location.hash は「#」の有無がルーターの版で変わりうるため
  describe("ログイン成功（login=success）", () => {
    it("成功のトーストを出す", async () => {
      logInAs("Taro");

      await renderAt("/?login=success#x");

      expect(await findToast(successMessage)).toBeInTheDocument();
    });

    it("URL の login を消しても、フラグメントは残す", async () => {
      logInAs("Taro");

      const router = await renderAt("/?login=success#x");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(router.state.location.href).toBe("/#x");
    });

    it("ほかの検索パラメーターを残しても、フラグメントは残す", async () => {
      logInAs("Taro");

      const router = await renderAt("/settings?welcome=true&login=success#x");

      await waitFor(() => expect(router.state.location.searchStr).toBe("?welcome=true"));
      expect(router.state.location.href).toBe("/settings?welcome=true#x");
    });

    it("履歴を残さずに URL の login を消す", async () => {
      logInAs("Taro");

      const router = await renderAt("/?login=success#x");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(router.history.length).toBe(1);
    });
  });

  describe("ログイン失敗（?error=）", () => {
    it("失敗のトーストを出す", async () => {
      await renderAt("/join/example?error=state_mismatch#x");

      expect(await findToast(genericMessage)).toBeInTheDocument();
    });

    it("URL の error を消しても、フラグメントは残す", async () => {
      const router = await renderAt("/join/example?error=state_mismatch#x");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(router.state.location.href).toBe("/join/example#x");
    });

    it("error_description も消して、フラグメントは残す", async () => {
      const router = await renderAt("/join/example?error=access_denied&error_description=xxx#x");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(router.state.location.href).toBe("/join/example#x");
    });

    it("ログイン中に開いても、URL の error を消してフラグメントは残す", async () => {
      logInAs("Taro");

      const router = await renderAt("/?error=state_mismatch#x");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(router.state.location.href).toBe("/#x");
    });
  });

  describe("フラグメントがないとき", () => {
    it("URL の login を消すと、href に # が付かない", async () => {
      logInAs("Taro");

      const router = await renderAt("/?login=success");

      await waitFor(() => expect(router.state.location.searchStr).toBe(""));
      expect(router.state.location.href).toBe("/");
    });
  });
});
