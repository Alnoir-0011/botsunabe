import type { CardInput } from "./card.ts";
import type { DishView } from "./pot-view.ts";

// 割り当て、味付け、参加者、ほかの人の札を含めないのは、鍋の記録で返してよいのが、本人の札と一品だけ（秘匿性のルール）のため。
// 没になった理由を含めないのは、S-10 が出さないため
export type RecordedDishView = DishView & {
  round: number;
  usedCard: Pick<CardInput, "title" | "description"> | null;
};

export type PotRecordView = {
  id: string;
  closedAt: number;
  dishes: RecordedDishView[];
};

export const potRecordIdPattern = /^[0-9a-f]{64}$/;

// 一覧が一品の名前だけを持つのは、1ページ20件×最大5品の、構想などの本文まで返すと、応答が膨らむため
export type HistoryRecordView = {
  id: string;
  closedAt: number;
  dishes: { round: number; title: string }[];
};

// total を cursor に関係なく同じにするのは、何ページ目でも、「囲んだ鍋 N回」が変わらないため
export type HistoryPage = {
  records: HistoryRecordView[];
  nextCursor: string | null;
  total: number;
};
