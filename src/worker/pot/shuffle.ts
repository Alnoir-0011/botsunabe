// Fisher-Yates で並べ替えるのは、どの並びも同じ確率にするため。乱数を差し込めるのは、偏りを決め打ちの乱数で確かめるため
export function shuffle<T>(items: readonly T[], randomInt: (maxExclusive: number) => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const swapIndex = randomInt(index + 1);
    const current = result[index] as T;
    result[index] = result[swapIndex] as T;
    result[swapIndex] = current;
  }
  return result;
}
