import type { PotView } from "../../shared/pot-view.ts";
import { DishDetails } from "../components/DishDetails.tsx";
import { NextRoundBar } from "../components/NextRoundBar.tsx";
import { RoundHeader } from "../components/RoundHeader.tsx";
import { UsedCard } from "../components/UsedCard.tsx";

export type RevealView = Extract<PotView, { stage: "reveal" }>;

// 割り当て（誰が引いたか）は届かない
export function RevealScreen({ view }: { view: RevealView }) {
  const { seasoning, round, rounds, reveal, role } = view;
  const { dish } = reveal;
  return (
    <>
      <RoundHeader seasoning={seasoning.decided.seasoning} round={round.number} rounds={rounds} />
      <p role="status" className="mt-2 text-right text-sm text-ink/70">
        煮込み上がりました
      </p>
      <section aria-label="今回の一品" className="mt-4 rounded-3xl bg-card p-5 text-card-ink">
        <p className="text-sm font-bold text-accent">今回の一品</p>
        <DishDetails dish={dish} />
      </section>
      <UsedCard round={round.number} heading="この一品に使われた、あなたの札" />
      {role === "host" && <NextRoundBar isFinal={round.number === rounds} />}
    </>
  );
}
