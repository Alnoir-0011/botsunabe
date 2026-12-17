import type { SeasoningId } from "../../shared/seasoning.ts";

// 画面と共有する shared/seasoning.ts に置かないのは、AI への指示文は煮込み（F-09）だけが使い、画面のバンドルに入れないため。
// Record にするのは、味付けを足したときに、指示文の書き忘れを型で検出するため
export const seasoningInstructions: Record<SeasoningId, string> = {
  plain: "方向性を指定せず、札だけから案を作る",
  junkApp:
    "役に立たないことに全力を注ぐアプリにする。作り込みの真剣さと目的のくだらなさの落差を大きくする",
  soloDev:
    "ポートフォリオとして見せられる実用アプリにする。想定ユーザーと解決する課題をはっきりさせる",
  kids: "小学生が使う前提にする。言葉はやさしくし、個人情報や課金は扱わない",
  miniGame: "1回3分以内で遊べるゲームにする。ルールは一言で説明できるものにする",
  tool: "特定の作業を楽にする道具にする。Webアプリ、CLI、拡張機能など形は問わない",
};
