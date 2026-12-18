import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { PotView } from "../../shared/pot-view.ts";
import { FixedActionBar } from "../components/FixedActionBar.tsx";
import { PotConnectionGate } from "../components/PotConnectionGate.tsx";
import { PotTable } from "../components/PotTable.tsx";
import { SeasoningVote } from "../components/SeasoningVote.tsx";
import { Spinner } from "../components/Spinner.tsx";
import { drawFailureMessage } from "../lib/drawFailureMessage.ts";
import { usePotConnection } from "../lib/PotConnectionContext.ts";
import { drawCard } from "../lib/potsApi.ts";
import { useReducedMotion } from "../lib/useReducedMotion.ts";
import { useRetryWhenStuck } from "../lib/useRetryWhenStuck.ts";
import { RevealScreen } from "./RevealScreen.tsx";
import { SimmerScreen } from "./SimmerScreen.tsx";

const unavailableMessage = "この鍋を表示できません。削除されたか、この端末は参加していません。";

type DrawingView = Extract<PotView, { stage: "draw" | "seasoning" | "simmer" | "reveal" }>;

// 選んでいる最中を全員に知らせる。つなぎ直したあとは新しい接続に印がないので、開き直したときにも送る。
// 選ぶのをやめたとき（失敗で選び直すとき、画面を離れるとき）は、cleanup で下ろす
function useAnnounceSelecting(selecting: boolean) {
  const { status, send } = usePotConnection();
  useEffect(() => {
    if (!selecting || status !== "open") {
      return;
    }
    send({ type: "selecting", selecting: true });
    return () => send({ type: "selecting", selecting: false });
  }, [selecting, status, send]);
}

function FaceDownCards({ slotCount }: { slotCount: number }) {
  const { potId } = usePotConnection();
  const [failure, setFailure] = useState<string>();
  // isPending を使わないのは、反映が次の描画まで遅れ、素早く2回押すと2回送るため。
  // 引いた札は交換も引き直しもできないので、描画の前の2回目の送信は、とくに避ける
  const [submitted, setSubmitted] = useState(false);
  const [picked, setPicked] = useState<number>();
  const [succeeded, setSucceeded] = useState(false);
  useRetryWhenStuck(succeeded);
  useAnnounceSelecting(picked !== undefined);
  const drawing = useMutation({
    mutationFn: (position: number) => drawCard(potId, position),
    onSuccess: () => setSucceeded(true),
    onError: (error) => {
      setFailure(drawFailureMessage(error));
      setSubmitted(false);
      setPicked(undefined);
    },
  });

  function draw() {
    if (submitted || picked === undefined) {
      return;
    }
    setFailure(undefined);
    setSubmitted(true);
    // 成功しても submitted を戻さないのは、引いたあとの表示への切り替えを、サーバーからの配信に任せるため
    drawing.mutate(picked);
  }

  const positions = Array.from({ length: slotCount }, (_, position) => position);
  return (
    <>
      <h2 className="mt-6 text-xl font-bold">裏向きの札から1枚選ぶ</h2>
      <p className="mt-1 text-sm text-ink/70">誰の手札かは、実食まで分かりません</p>
      <ul aria-label="裏向きの札" className="mt-4 flex flex-wrap justify-center gap-3 px-1 pt-3">
        {positions.map((position) => (
          // 位置は並びの番号で、どの手札かを表さない。番号が変わらない一覧なので、key に使える
          <li key={position}>
            <button
              type="button"
              disabled={submitted}
              aria-label={`裏向きの札 ${position + 1}`}
              aria-pressed={picked === position}
              onClick={() => setPicked(position)}
              className={`flex h-[100px] w-[72px] items-center justify-center rounded-xl bg-accent p-1.5 enabled:cursor-pointer motion-safe:transition-transform motion-safe:duration-200 motion-safe:enabled:active:scale-95 disabled:opacity-60 ${
                picked === position
                  ? "ring-4 ring-ink ring-offset-2 ring-offset-surface motion-safe:-translate-y-2 disabled:opacity-100"
                  : "motion-safe:enabled:hover:-translate-y-1"
              }`}
            >
              <span className="flex size-full items-center justify-center rounded-md border-2 border-accent-ink font-display text-2xl text-accent-ink">
                ?
              </span>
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
          onClick={draw}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-4 text-xl font-bold text-accent-ink enabled:cursor-pointer disabled:opacity-50"
        >
          この札を引く
          {submitted && <Spinner />}
        </button>
      </FixedActionBar>
    </>
  );
}

function Draw({ view, onRevealDone }: { view: DrawingView; onRevealDone: () => void }) {
  const { drawnCount, memberCount, hasDrawn, slotCount, seats } = view.draw;
  const seatOf = (seat: number) => seats.find((entry) => entry.seat === seat);
  const seasoning = view.stage === "draw" ? undefined : view.seasoning;
  const voteSeatOf = (seat: number) => seasoning?.seats.find((entry) => entry.seat === seat);
  return (
    <>
      <p className="mt-4 text-right text-sm text-ink/70">
        ラウンド {view.round.number} / {view.rounds}
      </p>
      {seasoning?.decided == null && (
        <p aria-live="polite" className="mt-1 text-right text-sm text-ink/70">
          {seasoning === undefined
            ? `${drawnCount} / ${memberCount}人が引き終わった`
            : `${seasoning.votedCount} / ${seasoning.memberCount}人が投票した`}
        </p>
      )}
      <PotTable
        illustration="/draw-table.svg"
        members={view.members}
        seatInfo={(member) => {
          if (seasoning !== undefined) {
            return { done: voteSeatOf(member.seat)?.hasVoted ?? false, doneLabel: "投票した" };
          }
          const entry = seatOf(member.seat);
          return {
            done: entry?.hasDrawn ?? false,
            // 自分の選択中は出さない。選んでいる本人は、自分の札の強調で分かる
            detail: entry?.isSelecting && !member.isMe ? "選択中" : undefined,
          };
        }}
      />
      {seasoning !== undefined ? (
        <SeasoningVote progress={seasoning} onRevealDone={onRevealDone} />
      ) : hasDrawn ? (
        <p className="mt-6">引きました。ほかの人を待っています。</p>
      ) : (
        <FaceDownCards slotCount={slotCount} />
      )}
    </>
  );
}

// 味付けが決まると、サーバーのビューはすぐ煮込みの段階になる（煮込みが演出より先に終われば、実食の段階になる）。同率1位の演出（投票結果とルーレット）を、投票の最中から見ていた画面は、
// 見終わるまで、この画面で続ける。待たない人（確定のあとに開いた、再読み込みした、動きを減らす設定の人）は、すぐ煮込みの画面にする。
// 見た・見終わったをラウンドの番号で持つのは、次のラウンドの同率1位の演出を、前のラウンドの記録で飛ばさないため
function useVoteReveal(view: PotView | null | undefined) {
  const reducedMotion = useReducedMotion();
  const [watchedRound, setWatchedRound] = useState<number | null>(null);
  const [doneRound, setDoneRound] = useState<number | null>(null);
  const roundNumber = view?.round?.number ?? null;
  if (
    view?.stage === "seasoning" &&
    view.seasoning.decided === null &&
    watchedRound !== roundNumber
  ) {
    setWatchedRound(roundNumber);
  }
  const revealing =
    (view?.stage === "simmer" || view?.stage === "reveal") &&
    watchedRound === roundNumber &&
    view.seasoning.decided.lot !== null &&
    !reducedMotion &&
    doneRound !== roundNumber;
  return { revealing, finish: () => setDoneRound(roundNumber) };
}

function DrawRoom({
  view,
  revealing,
  onRevealDone,
}: {
  view: DrawingView;
  revealing: boolean;
  onRevealDone: () => void;
}) {
  if (!revealing && view.stage === "simmer") {
    return <SimmerScreen view={view} />;
  }
  if (!revealing && view.stage === "reveal") {
    return <RevealScreen view={view} />;
  }
  return <Draw view={view} onRevealDone={onRevealDone} />;
}

// 見出しを画面に出さないのは、デザインが、見出しの場所にラウンドと進み具合を置いているため。読み上げには残す
export function DrawScreen() {
  const { view } = usePotConnection();
  const { revealing, finish } = useVoteReveal(view);
  const showsDish = !revealing && (view?.stage === "simmer" || view?.stage === "reveal");
  return (
    <>
      <h1 className="sr-only">{showsDish ? "煮込み・実食" : "札を引く"}</h1>
      <PotConnectionGate unavailableMessage={unavailableMessage}>
        {(gated) =>
          gated.stage === "draw" ||
          gated.stage === "seasoning" ||
          gated.stage === "simmer" ||
          gated.stage === "reveal" ? (
            <DrawRoom view={gated} revealing={revealing} onRevealDone={finish} />
          ) : null
        }
      </PotConnectionGate>
    </>
  );
}
