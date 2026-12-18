import { type SeasoningId, seasoningLabels } from "../../shared/seasoning.ts";

export function RoundHeader({
  seasoning,
  round,
  rounds,
}: {
  seasoning: SeasoningId;
  round: number;
  rounds: number;
}) {
  return (
    <div className="mt-4 flex items-center justify-between gap-3">
      <p className="rounded-full border-2 border-accent px-4 py-1.5 text-sm font-bold">
        味付け：{seasoningLabels[seasoning]}
      </p>
      <p className="shrink-0 text-sm text-ink/70">
        ラウンド {round} / {rounds}
      </p>
    </div>
  );
}
