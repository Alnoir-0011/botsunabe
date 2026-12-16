import { DrawScreen } from "./DrawScreen.tsx";
import { ResultScreen } from "./ResultScreen.tsx";
import { SimmerScreen } from "./SimmerScreen.tsx";
import { WaitingScreen } from "./WaitingScreen.tsx";

export type PotRoomStage = "waiting" | "draw" | "simmer" | "result";

export function PotRoom({ stage, potId }: { stage: PotRoomStage; potId: string }) {
  switch (stage) {
    case "waiting":
      return <WaitingScreen potId={potId} />;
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
