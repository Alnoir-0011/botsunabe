import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { nextRoundFailureMessage } from "../lib/nextRoundFailureMessage.ts";
import { usePotConnection } from "../lib/PotConnectionContext.ts";
import { nextRoundPot } from "../lib/potsApi.ts";
import { useRetryWhenStuck } from "../lib/useRetryWhenStuck.ts";
import { FixedActionBar } from "./FixedActionBar.tsx";
import { Spinner } from "./Spinner.tsx";

// 進む先をサーバーが決めるので、画面は、押す前に分かる最終ラウンドかどうかで、文言だけを変える
export function NextRoundBar({ isFinal }: { isFinal: boolean }) {
  const { potId } = usePotConnection();
  const [failure, setFailure] = useState<string>();
  // isPending を使わないのは、反映が次の描画まで遅れ、素早く2回押すと2回送るため
  const [submitted, setSubmitted] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  useRetryWhenStuck(succeeded);
  const advancing = useMutation({
    mutationFn: () => nextRoundPot(potId),
    onSuccess: () => setSucceeded(true),
    onError: (error) => {
      setFailure(nextRoundFailureMessage(error));
      setSubmitted(false);
    },
  });

  function advance() {
    if (submitted) {
      return;
    }
    setFailure(undefined);
    setSubmitted(true);
    // 成功しても submitted を戻さないのは、全員の画面が、サーバーからの配信で切り替わるため
    advancing.mutate();
  }

  return (
    <>
      <div className="h-32" aria-hidden="true" />
      <FixedActionBar>
        {failure !== undefined && (
          <p role="alert" className="mb-2 text-sm">
            {failure}
          </p>
        )}
        <p className="mb-2 text-sm text-ink/70">奉行にだけ表示</p>
        <button
          type="button"
          disabled={submitted}
          onClick={advance}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-4 text-xl font-bold text-accent-ink enabled:cursor-pointer disabled:opacity-50"
        >
          {isFinal ? "結果を見る" : "次のラウンドへ"}
          {submitted && <Spinner />}
        </button>
      </FixedActionBar>
    </>
  );
}
