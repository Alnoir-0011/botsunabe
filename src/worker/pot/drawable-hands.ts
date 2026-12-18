import type { PotSettings } from "../../shared/pot-settings.ts";

// 「消す」の鍋でも手札の行を消さず、引かれた手札の ID から残りを求める。
// 行を消すと、持ち主の手札の取得の応答が変わり、どの札が引かれたかが分かるため
export function selectDrawableHandIds(input: {
  drawnCards: PotSettings["drawnCards"];
  handIds: readonly string[];
  drawnHandIds: ReadonlySet<string>;
}): string[] {
  if (input.drawnCards === "keep") {
    return [...input.handIds];
  }
  return input.handIds.filter((handId) => !input.drawnHandIds.has(handId));
}
