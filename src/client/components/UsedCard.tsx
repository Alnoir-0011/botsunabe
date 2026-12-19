import { useQuery } from "@tanstack/react-query";
import { usePotConnection } from "../lib/PotConnectionContext.ts";
import { fetchUsedCard } from "../lib/potsApi.ts";
import { useUsedCardQueryKey } from "../lib/useUsedCardQueryKey.ts";

// 使われた札を WebSocket でなく HTTP で取るのは、手札の中身を、接続のときの1回の認証だけで流さないため
export function UsedCard({ round, heading }: { round: number; heading: string }) {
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
      <p className="text-sm font-bold text-accent">{heading}</p>
      <h3 className="mt-1 text-lg font-bold">{title}</h3>
      <p className="mt-1 whitespace-pre-line">{description}</p>
      <p className="mt-2 text-sm whitespace-pre-line">没になった理由：{reason}</p>
    </section>
  );
}
