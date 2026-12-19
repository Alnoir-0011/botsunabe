import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { recordPot } from "./record-pot.ts";
import type * as schema from "./schema.ts";

export type ClosingContext = {
  env: Env;
  // 鍋の Durable Object の ID。D1 に書く行の ID に使う（再試行で二重に書かないため）
  potId: string;
  db: DrizzleSqliteDODatabase<typeof schema>;
};

// 鍋のデータを削除する前に、順に実行する処理。鍋の記録（F-15）とゲストの引き継ぎ（F-13）が、productionSteps に並ぶ。
// 1つでも失敗したら、鍋は削除されない。D1 と Durable Object をまたぐ書き込みに外部キー制約がかからず、書き写しに失敗したまま消すと、記録が戻らないため。
// 同じ鍋で2回実行されても壊れないように書く（失敗後の再試行で、書き終えた分をもう一度通るため）
export type ClosingStep = (context: ClosingContext) => Promise<void>;

// ゲストの引き継ぎ（F-13）は、鍋の記録より前に足す。引き継いだゲストの分も、記録に含めるため
const productionSteps: readonly ClosingStep[] = [recordPot];

// 差し替え口をテスト用の関数に分けるのは、export した配列だと、実行中にどこからでも push でき、同じ isolate の全鍋の閉じる処理が変わるため
let override: readonly ClosingStep[] | undefined;

export const closingSteps = (): readonly ClosingStep[] => override ?? productionSteps;

export function overrideClosingStepsForTest(steps: readonly ClosingStep[] | undefined): void {
  override = steps;
}
