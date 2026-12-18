import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { DecidedSeasoning, SeasoningProgress } from "../../shared/pot-view.ts";
import { type SeasoningId, seasoningIds, seasoningLabels } from "../../shared/seasoning.ts";
import { usePotConnection } from "../lib/PotConnectionContext.ts";
import { voteSeasoning } from "../lib/potsApi.ts";
import { useReducedMotion } from "../lib/useReducedMotion.ts";
import { useRetryWhenStuck } from "../lib/useRetryWhenStuck.ts";
import { voteFailureMessage } from "../lib/voteFailureMessage.ts";
import { FixedActionBar } from "./FixedActionBar.tsx";
import { SeasoningRoulette } from "./SeasoningRoulette.tsx";
import { Spinner } from "./Spinner.tsx";

function VoteForm() {
  const { potId } = usePotConnection();
  const [failure, setFailure] = useState<string>();
  // isPending を使わないのは、反映が次の描画まで遅れ、素早く2回押すと2回送るため。票は変えられないので、2回目の送信は避ける
  const [submitted, setSubmitted] = useState(false);
  const [picked, setPicked] = useState<SeasoningId>();
  const [succeeded, setSucceeded] = useState(false);
  useRetryWhenStuck(succeeded);
  const voting = useMutation({
    mutationFn: (seasoning: SeasoningId) => voteSeasoning(potId, seasoning),
    onSuccess: () => setSucceeded(true),
    onError: (error) => {
      setFailure(voteFailureMessage(error));
      setSubmitted(false);
      setPicked(undefined);
    },
  });

  function vote() {
    if (submitted || picked === undefined) {
      return;
    }
    setFailure(undefined);
    setSubmitted(true);
    // 成功しても submitted を戻さないのは、投票したあとの表示への切り替えを、サーバーからの配信に任せるため
    voting.mutate(picked);
  }

  return (
    <>
      <h2 className="mt-6 text-xl font-bold">味付けを選ぶ</h2>
      <p className="mt-1 text-sm text-ink/70">
        全員の投票で決まります。同率1位のときは、ルーレットで決まります
      </p>
      <ul aria-label="味付け" className="mt-4 grid gap-2">
        {seasoningIds.map((id) => (
          <li key={id}>
            <button
              type="button"
              disabled={submitted}
              aria-pressed={picked === id}
              onClick={() => setPicked(id)}
              className={`w-full rounded-xl bg-card px-4 py-3 text-left font-bold text-card-ink enabled:cursor-pointer disabled:opacity-60 ${
                picked === id ? "ring-4 ring-ink ring-offset-2 ring-offset-surface" : ""
              }`}
            >
              {seasoningLabels[id]}
            </button>
          </li>
        ))}
      </ul>
      <div className="h-32" aria-hidden="true" />
      <FixedActionBar>
        {failure !== undefined && (
          <p role="alert" className="mb-2 text-sm">
            {failure}
          </p>
        )}
        <button
          type="button"
          disabled={picked === undefined || submitted}
          onClick={vote}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-4 text-xl font-bold text-accent-ink enabled:cursor-pointer disabled:opacity-50"
        >
          この味付けに投票
          {submitted && <Spinner />}
        </button>
      </FixedActionBar>
    </>
  );
}

function Tally({
  decided,
  mark,
}: {
  decided: DecidedSeasoning;
  mark: (id: SeasoningId) => string;
}) {
  return (
    <ul aria-label="投票結果" className="mt-3 grid gap-2">
      {decided.tally.map(({ seasoning, votes }) => {
        const badge = mark(seasoning);
        return (
          <li
            key={seasoning}
            className={`flex items-center justify-between gap-2 rounded-xl bg-card px-4 py-2 text-card-ink ${
              votes === 0 ? "opacity-60" : ""
            } ${badge === "" ? "" : "ring-4 ring-ink ring-offset-2 ring-offset-surface"}`}
          >
            <span className="font-bold">{seasoningLabels[seasoning]}</span>
            <span className="shrink-0 text-sm">
              {badge !== "" && <strong className="mr-2">{badge}</strong>}
              {votes}票
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Decided({ decided }: { decided: DecidedSeasoning }) {
  return (
    <>
      <h2 className="mt-6 text-xl font-bold">味付けが決まりました</h2>
      <p className="mt-3 rounded-xl bg-card px-4 py-3 text-lg font-bold text-card-ink">
        {seasoningLabels[decided.seasoning]}
      </p>
      {decided.lot !== null && (
        <p className="mt-2 text-sm text-ink/70">同率1位だったため、ルーレットで決まりました</p>
      )}
      <h3 className="mt-6 text-sm font-bold text-ink/70">投票結果</h3>
      <Tally decided={decided} mark={(id) => (id === decided.seasoning ? "決定" : "")} />
    </>
  );
}

export const tallyRevealMs = 2500;

function TallyBeforeRoulette({
  decided,
  onDone,
}: {
  decided: DecidedSeasoning;
  onDone: () => void;
}) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: 切り替えるのは、表示した1回だけ
  useEffect(() => {
    const timer = setTimeout(onDone, tallyRevealMs);
    return () => clearTimeout(timer);
  }, []);
  const candidates = decided.lot?.candidates ?? [];
  return (
    <>
      <h2 className="mt-6 text-xl font-bold">投票結果</h2>
      <p role="status" className="mt-1 text-sm text-ink/70">
        同率1位のため、ルーレットで決めます
      </p>
      <Tally decided={decided} mark={(id) => (candidates.includes(id) ? "同率1位" : "")} />
    </>
  );
}

// 確定のあとに開いた人、再読み込みした人に回さないのは、演出をサーバーの状態に依存させず、再生済みの記録を持たないため
export function SeasoningVote({
  progress,
  onRevealDone,
}: {
  progress: SeasoningProgress;
  // 演出（投票結果とルーレット）を見終わったことを、煮込みの画面へ移ってよい合図として親に伝える
  onRevealDone?: () => void;
}) {
  const { hasVoted, decided } = progress;
  const [sawUndecided] = useState(decided === null);
  const [tallyDone, setTallyDone] = useState(false);
  const [rouletteDone, setRouletteDone] = useState(false);
  const reducedMotion = useReducedMotion();

  if (decided === null) {
    return hasVoted ? <p className="mt-6">投票しました。ほかの人を待っています。</p> : <VoteForm />;
  }
  if (sawUndecided && decided.lot !== null && !reducedMotion && !rouletteDone) {
    if (!tallyDone) {
      return <TallyBeforeRoulette decided={decided} onDone={() => setTallyDone(true)} />;
    }
    return (
      <>
        <h2 className="mt-6 text-xl font-bold">同率1位のルーレット</h2>
        <p role="status" className="mt-1 text-sm text-ink/70">
          ルーレットで決めています…
        </p>
        <SeasoningRoulette
          candidates={decided.lot.candidates}
          result={decided.seasoning}
          onDone={() => {
            setRouletteDone(true);
            onRevealDone?.();
          }}
        />
      </>
    );
  }
  return <Decided decided={decided} />;
}
