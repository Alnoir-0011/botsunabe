import type { DishView } from "../../shared/pot-view.ts";

// 実食（S-06）と鍋の記録（S-10）で、一品の中身を同じ見た目にするための部品。
// 見出しの階層を呼び出し側が決めるのは、S-06 は1品だけ、S-10 は見出しの下に複数の一品が並ぶため
export function DishDetails({ dish, Heading = "h2" }: { dish: DishView; Heading?: "h2" | "h3" }) {
  const Sub = Heading === "h2" ? "h3" : "h4";
  return (
    <>
      <Heading className="mt-1 break-words text-2xl font-bold">{dish.title}</Heading>
      <p className="mt-1 break-words">{dish.tagline}</p>
      <Sub className="mt-4 font-bold">構想</Sub>
      <p className="mt-1 break-words whitespace-pre-line">{dish.concept}</p>
      <Sub className="mt-4 font-bold">主な機能</Sub>
      <ul className="mt-1 list-disc pl-5">
        {dish.coreFeatures.map((feature) => (
          <li key={feature} className="break-words">
            {feature}
          </li>
        ))}
      </ul>
      <Sub className="mt-4 font-bold">闇ポイント</Sub>
      <p className="mt-1 break-words">{dish.yamiPoint}</p>
    </>
  );
}
