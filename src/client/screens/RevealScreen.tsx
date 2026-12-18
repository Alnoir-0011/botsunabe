import { useQuery } from "@tanstack/react-query";
import type { PotView } from "../../shared/pot-view.ts";
import { FixedActionBar } from "../components/FixedActionBar.tsx";
import { RoundHeader } from "../components/RoundHeader.tsx";
import { usePotConnection } from "../lib/PotConnectionContext.ts";
import { fetchUsedCard } from "../lib/potsApi.ts";
import { useUsedCardQueryKey } from "../lib/useUsedCardQueryKey.ts";

export type RevealView = Extract<PotView, { stage: "reveal" }>;

// 使われた札を WebSocket でなく HTTP で取るのは、手札の中身を、接続のときの1回の認証だけで流さないため
function UsedCard({ round }: { round: number }) {
  const { potId } = usePotConnection();
  const usedCard = useQuery({
    queryKey: useUsedCardQueryKey(round),
    queryFn: ({ signal }) => fetchUsedCard(potId, signal),
    retry: false,
  });
  if (usedCard.isError) {
    return (
      <div className="mt-6">
        <p role="alert" className="text-sm">
          使われた札を読み込めませんでした。
        </p>
        <button
          type="button"
          onClick={() => void usedCard.refetch()}
          className="mt-2 rounded-xl border-2 border-accent px-4 py-2 text-sm font-bold"
        >
          もう一度読み込む
        </button>
      </div>
    );
  }
  if (usedCard.data === undefined) {
    return <p className="mt-6 text-sm text-ink/70">使われた札を読み込んでいます…</p>;
  }
  const { title, description, reason } = usedCard.data;
  return (
    <section aria-label="使われたあなたの札" className="mt-6 rounded-3xl bg-card p-5 text-card-ink">
      <p className="text-sm font-bold text-accent">この一品に使われた、あなたの札</p>
      <h3 className="mt-1 text-lg font-bold">{title}</h3>
      <p className="mt-1 whitespace-pre-line">{description}</p>
      <p className="mt-2 text-sm whitespace-pre-line">没になった理由：{reason}</p>
    </section>
  );
}

// 割り当て（誰が引いたか）は届かない。「次のラウンドへ」は F-12 まで押せない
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
        <h2 className="mt-1 text-2xl font-bold">{dish.title}</h2>
        <p className="mt-1">{dish.tagline}</p>
        <h3 className="mt-4 font-bold">構想</h3>
        <p className="mt-1 whitespace-pre-line">{dish.concept}</p>
        <h3 className="mt-4 font-bold">主な機能</h3>
        <ul className="mt-1 list-disc pl-5">
          {dish.coreFeatures.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
        <h3 className="mt-4 font-bold">闇ポイント</h3>
        <p className="mt-1">{dish.yamiPoint}</p>
      </section>
      <UsedCard round={round.number} />
      <div className="h-32" aria-hidden="true" />
      {role === "host" && (
        <FixedActionBar>
          <p className="mb-2 text-sm text-ink/70">奉行にだけ表示</p>
          <button
            type="button"
            disabled
            className="w-full rounded-2xl bg-accent py-4 text-xl font-bold text-accent-ink disabled:opacity-50"
          >
            次のラウンドへ
          </button>
        </FixedActionBar>
      )}
    </>
  );
}
