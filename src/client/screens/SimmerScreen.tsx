import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import type { PotView } from "../../shared/pot-view.ts";
import { FixedActionBar } from "../components/FixedActionBar.tsx";
import { NextRoundBar } from "../components/NextRoundBar.tsx";
import { RoundHeader } from "../components/RoundHeader.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { usePotConnection } from "../lib/PotConnectionContext.ts";
import { resimmerPot } from "../lib/potsApi.ts";
import { resimmerFailureMessage } from "../lib/resimmerFailureMessage.ts";
import { useRetryWhenStuck } from "../lib/useRetryWhenStuck.ts";

export type SimmerView = Extract<PotView, { stage: "simmer" }>;

function ResimmerButton() {
  const { potId } = usePotConnection();
  const [failure, setFailure] = useState<string>();
  // isPending を使わないのは、反映が次の描画まで遅れ、素早く2回押すと2回送るため
  const [submitted, setSubmitted] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  useRetryWhenStuck(succeeded);
  const resimmering = useMutation({
    mutationFn: () => resimmerPot(potId),
    onSuccess: () => setSucceeded(true),
    onError: (error) => {
      setFailure(resimmerFailureMessage(error));
      setSubmitted(false);
    },
  });

  function resimmer() {
    if (submitted) {
      return;
    }
    setFailure(undefined);
    setSubmitted(true);
    // 成功しても submitted を戻さないのは、全員の画面が、サーバーからの配信で煮込み直しの表示に切り替わるため
    resimmering.mutate();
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
        <p className="mb-2 text-sm text-ink/70">煮込み直せるのは、1ラウンドに1回だけです。</p>
        <button
          type="button"
          disabled={submitted}
          onClick={resimmer}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-4 text-xl font-bold text-accent-ink disabled:opacity-50"
        >
          煮込み直す
          {submitted && <Spinner />}
        </button>
      </FixedActionBar>
    </>
  );
}

function Simmering({ resimmered }: { resimmered: boolean }) {
  return (
    <>
      <p role="status" className="mt-6 flex items-center justify-center gap-2 text-xl font-bold">
        <Spinner />
        {resimmered ? "煮込み直し中…" : "煮込み中…"}
      </p>
      <p className="mt-2 text-center text-sm text-ink/70">
        引かれた札を、1つの案に煮込んでいます。
      </p>
    </>
  );
}

function Burnt({
  resimmered,
  isHost,
  isFinal,
}: {
  resimmered: boolean;
  isHost: boolean;
  isFinal: boolean;
}) {
  if (resimmered) {
    return (
      <>
        <p role="alert" className="mt-6 text-center text-xl font-bold">
          煮込み直しても、うまく煮込めませんでした。
        </p>
        <p className="mt-2 text-center text-sm text-ink/70">このラウンドは、一品なしで進みます。</p>
        {isHost && <NextRoundBar isFinal={isFinal} />}
      </>
    );
  }
  return (
    <>
      <p role="alert" className="mt-6 text-center text-xl font-bold">
        うまく煮込めませんでした。
      </p>
      {isHost ? (
        <ResimmerButton />
      ) : (
        <p className="mt-2 text-center text-sm text-ink/70">奉行が煮込み直すのを待っています。</p>
      )}
    </>
  );
}

export function SimmerScreen({ view }: { view: SimmerView }) {
  const { seasoning, round, rounds, simmer, role } = view;
  return (
    <>
      <RoundHeader seasoning={seasoning.decided.seasoning} round={round.number} rounds={rounds} />
      <div className="mt-4 rounded-3xl bg-panel px-4 py-6">
        <img
          src="/top-illustration.svg"
          alt=""
          width="480"
          height="530"
          className="mx-auto h-44 w-auto motion-safe:animate-pulse"
        />
      </div>
      {simmer.burnt ? (
        <Burnt
          resimmered={simmer.resimmered}
          isHost={role === "host"}
          isFinal={round.number === rounds}
        />
      ) : (
        <Simmering resimmered={simmer.resimmered} />
      )}
    </>
  );
}
