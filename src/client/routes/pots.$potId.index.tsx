import { createFileRoute } from "@tanstack/react-router";
import { usePotConnection } from "../lib/PotConnectionContext.ts";
import { pageHead } from "../lib/pageTitle.ts";
import { PotRoom, potRoomStage } from "../screens/PotRoom.tsx";

export const Route = createFileRoute("/pots/$potId/")({
  head: () => pageHead("鍋の部屋"),
  component: PotRoomRoute,
});

// 段階を経路でなく鍋の状態から決めるのは、奉行の操作で、全員の画面が同時に切り替わるため
function PotRoomRoute() {
  const { view } = usePotConnection();
  return <PotRoom stage={potRoomStage(view)} />;
}
