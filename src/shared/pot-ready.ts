// 判定だけを共有するのは、手札の数え方が画面（配信された枚数）と Worker（SQL の集計）で違い、数え方までは共有できないため
export function isReadyToStart(input: {
  handCounts: number[];
  capacity: number;
  handSize: number;
}): boolean {
  return (
    input.handCounts.length === input.capacity &&
    input.handCounts.every((handCount) => handCount >= input.handSize)
  );
}
