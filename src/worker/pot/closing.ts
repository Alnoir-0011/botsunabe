import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import type * as schema from "./schema.ts";

export type ClosingContext = {
  env: Env;
  db: DrizzleSqliteDODatabase<typeof schema>;
};

// 鍋のデータを削除する前に、順に実行する処理。鍋の記録（F-15）とゲストの引き継ぎ（F-13）が、productionSteps へ足す。
// 1つでも失敗したら、鍋は削除されない。D1 と Durable Object をまたぐ書き込みに外部キー制約がかからず、書き写しに失敗したまま消すと、記録が戻らないため。
// 同じ鍋で2回実行されても壊れないように書く（失敗後の再試行で、書き終えた分をもう一度通るため）
export type ClosingStep = (context: ClosingContext) => Promise<void>;

const productionSteps: readonly ClosingStep[] = [];

// 差し替え口をテスト用の関数に分けるのは、export した配列だと、実行中にどこからでも push でき、同じ isolate の全鍋の閉じる処理が変わるため
let override: readonly ClosingStep[] | undefined;

export const closingSteps = (): readonly ClosingStep[] => override ?? productionSteps;

export function overrideClosingStepsForTest(steps: readonly ClosingStep[] | undefined): void {
  override = steps;
}
