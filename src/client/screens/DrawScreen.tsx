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
import { useRetryWhenStuck } from "../lib/useRetryWhenStuck.ts";

const unavailableMessage = "この鍋を表示できません。削除されたか、この端末は参加していません。";

type DrawingView = Extract<PotView, { stage: "draw" | "seasoning" }>;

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

function Draw({ view }: { view: DrawingView }) {
  const { drawnCount, memberCount, hasDrawn, slotCount, seats } = view.draw;
  const seatOf = (seat: number) => seats.find((entry) => entry.seat === seat);
  const seasoning = view.stage === "seasoning" ? view.seasoning : undefined;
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
        <SeasoningVote progress={seasoning} />
      ) : hasDrawn ? (
        <p className="mt-6">引きました。ほかの人を待っています。</p>
      ) : (
        <FaceDownCards slotCount={slotCount} />
      )}
    </>
  );
}

// 見出しを画面に出さないのは、デザインが、見出しの場所にラウンドと進み具合を置いているため。読み上げには残す
export function DrawScreen() {
  return (
    <>
      <h1 className="sr-only">札を引く</h1>
      <PotConnectionGate unavailableMessage={unavailableMessage}>
        {(view) =>
          view.stage === "draw" || view.stage === "seasoning" ? <Draw view={view} /> : null
        }
      </PotConnectionGate>
    </>
  );
}
