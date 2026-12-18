import type { PotView } from "../../shared/pot-view.ts";
import { DrawScreen } from "./DrawScreen.tsx";
import { ResultScreen } from "./ResultScreen.tsx";
import { SimmerScreen } from "./SimmerScreen.tsx";
import { WaitingScreen } from "./WaitingScreen.tsx";

export type PotRoomStage = "waiting" | "draw" | "simmer" | "result";

// 接続前（view がない）を待合にするのは、読み込み中と、鍋が消えた（gone）ときの表示を、待合の画面が受け持っているため
export function potRoomStage(view: PotView | undefined): PotRoomStage {
  // 味付けの投票は、札を引く画面（S-05）の続き
  return view?.stage === "draw" || view?.stage === "seasoning" ? "draw" : "waiting";
}

export function PotRoom({ stage }: { stage: PotRoomStage }) {
  switch (stage) {
    case "waiting":
      return <WaitingScreen />;
    case "draw":
      return <DrawScreen />;
    case "simmer":
      return <SimmerScreen />;
    case "result":
      return <ResultScreen />;
    default: {
      const unknownStage: never = stage;
      throw new Error(`知らない段階です: ${unknownStage}`);
    }
  }
}
