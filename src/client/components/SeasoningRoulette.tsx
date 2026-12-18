import { useEffect, useState } from "react";
import { type SeasoningId, seasoningLabels } from "../../shared/seasoning.ts";

export const rouletteDurationMs = 4000;

const settleMs = 500;
const fullTurns = 5;
const center = 150;
const radius = 140;

// Tailwind は、組み立てた文字列のクラス名を拾えないため、すべて書き出す。
// 文字色は、席の丸印（PotTable）と同じ組み合わせ。橙の上は暗い文字にしないと、読めない
const colors = [
  { fill: "fill-seat-host", text: "fill-seat-host-ink" },
  { fill: "fill-seat-1", text: "fill-panel-ink" },
  { fill: "fill-seat-2", text: "fill-panel-ink" },
  { fill: "fill-seat-3", text: "fill-panel-ink" },
] as const;

function pointAt(angle: number, distance: number): [number, number] {
  const radian = ((angle - 90) * Math.PI) / 180;
  return [center + distance * Math.cos(radian), center + distance * Math.sin(radian)];
}

function sectorPath(index: number, count: number): string {
  const span = 360 / count;
  const [x1, y1] = pointAt(index * span, radius);
  const [x2, y2] = pointAt((index + 1) * span, radius);
  const large = span > 180 ? 1 : 0;
  return `M${center} ${center} L${x1} ${y1} A${radius} ${radius} 0 ${large} 1 ${x2} ${y2} Z`;
}

export function landingRotation(index: number, count: number): number {
  return fullTurns * 360 - (index + 0.5) * (360 / count);
}

function SectorLabel({ id, index, count }: { id: SeasoningId; index: number; count: number }) {
  const color = colors[index % colors.length];
  const middle = (index + 0.5) * (360 / count);
  // 左半分の文字を逆さにしないため、向きを反転して、外側から中心へ向けて書く
  const flip = middle > 180;
  const label = seasoningLabels[id];
  return (
    <text
      transform={`rotate(${flip ? middle + 90 : middle - 90} ${center} ${center})`}
      x={flip ? center - radius + 12 : center + radius - 12}
      y={center}
      textAnchor={flip ? "start" : "end"}
      dominantBaseline="central"
      textLength={Math.min(105, label.length * 16)}
      lengthAdjust="spacingAndGlyphs"
      className={`${color?.text} text-base font-bold`}
    >
      {label}
    </text>
  );
}

// 結果を画面で決めないのは、全員の画面を同じ味付けに止めるため。この部品は、止まる位置を合わせるだけ
export function SeasoningRoulette({
  candidates,
  result,
  onDone,
}: {
  candidates: SeasoningId[];
  result: SeasoningId;
  onDone: () => void;
}) {
  const [rotation, setRotation] = useState(0);
  const resultIndex = Math.max(candidates.indexOf(result), 0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 回し始めるのは、表示した1回だけ。候補や結果は、回している間に変わらない
  useEffect(() => {
    // すぐに回転を設定しないのは、回る前の角度が描画されていないと、CSS の遷移が始まらないため
    const start = setTimeout(
      () => setRotation(landingRotation(resultIndex, candidates.length)),
      50,
    );
    const done = setTimeout(onDone, rouletteDurationMs + settleMs);
    return () => {
      clearTimeout(start);
      clearTimeout(done);
    };
  }, []);

  return (
    <div className="relative mx-auto mt-4 size-72 max-w-full">
      <svg
        viewBox="0 0 300 300"
        aria-hidden="true"
        focusable="false"
        data-testid="roulette-wheel"
        className="size-full rounded-full bg-panel"
        style={{
          transform: `rotate(${rotation}deg)`,
          transition: `transform ${rouletteDurationMs}ms cubic-bezier(0.12, 0.6, 0.1, 1)`,
        }}
      >
        {candidates.map((id, index) => (
          <path
            key={id}
            d={sectorPath(index, candidates.length)}
            className={`${colors[index % colors.length]?.fill} stroke-panel stroke-2`}
          />
        ))}
        {candidates.map((id, index) => (
          <SectorLabel key={id} id={id} index={index} count={candidates.length} />
        ))}
      </svg>
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
        className="absolute top-0 left-1/2 size-8 -translate-x-1/2 -translate-y-1/3 fill-accent stroke-panel stroke-1"
      >
        <path d="M12 22 L3 4 L21 4 Z" />
      </svg>
    </div>
  );
}
