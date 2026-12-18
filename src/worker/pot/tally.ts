import { type SeasoningId, seasoningIds } from "../../shared/seasoning.ts";

// 最多得票の味付けを seasoningIds の順に返す。確定のあとも、票から同率1位の候補を求め直すために使う。
// 票がないときに例外にするのは、Math.max() が -Infinity になり、空の候補を黙って返してしまうため
export function leadingSeasonings(votes: readonly SeasoningId[]): SeasoningId[] {
  if (votes.length === 0) {
    throw new RangeError("votes must not be empty");
  }
  const counts = new Map<SeasoningId, number>();
  for (const vote of votes) {
    counts.set(vote, (counts.get(vote) ?? 0) + 1);
  }
  const top = Math.max(...counts.values());
  return seasoningIds.filter((id) => counts.get(id) === top);
}

// 同率1位の候補を seasoningIds の順に並べてから選ぶのは、乱数の値と結果の対応を決め打ちで確かめられるようにするため。
// 乱数を差し込めるのは、偏りを確率でなく、決め打ちの乱数で確かめるため（確率のテストは、まれに失敗する）
export function tallySeasoning(
  votes: readonly SeasoningId[],
  randomInt: (maxExclusive: number) => number,
): SeasoningId {
  const leaders = leadingSeasonings(votes);
  const winner = leaders.length === 1 ? leaders[0] : leaders[randomInt(leaders.length)];
  if (winner === undefined) {
    throw new Error("tally out of range");
  }
  return winner;
}
