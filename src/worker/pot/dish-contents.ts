// ライブラリのエスケープ関数を使わず、ASCII の記号すべてに \ を付けるのは、
// 今ある記録を変換する SQL（migrations/ の変換）と、結果を1文字も違えないため。規則を変えるときは両方を直す
const escapeMarkdown = (value: string) =>
  value
    .replace(/\r\n?/g, "\n")
    .replace(/[!-/:-@[-`{-~]/g, "\\$&")
    .replaceAll("\n", "\\\n");

type DishParts = {
  concept: string;
  coreFeatures: string[];
  yamiPoint: string;
};

export function buildDishContents({ concept, coreFeatures, yamiPoint }: DishParts): string {
  return [
    "## 構想",
    escapeMarkdown(concept),
    "## 主な機能",
    coreFeatures.map((feature) => `- ${escapeMarkdown(feature)}`).join("\n"),
    "## 闇ポイント",
    escapeMarkdown(yamiPoint),
  ].join("\n\n");
}

// 空を許すのは、列を足す前の一品（鍋の中の一品と、切り替え中に前の版が書いた記録）が、古い3列にしか中身を持たないため
export function contentsOf(dish: {
  contents: string;
  concept: string;
  coreFeatures: string;
  yamiPoint: string;
}): string {
  return (
    dish.contents ||
    buildDishContents({
      concept: dish.concept,
      coreFeatures: JSON.parse(dish.coreFeatures) as string[],
      yamiPoint: dish.yamiPoint,
    })
  );
}
