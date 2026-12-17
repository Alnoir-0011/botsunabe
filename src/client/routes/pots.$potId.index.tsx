import { createFileRoute } from "@tanstack/react-router";
import { PotRoom } from "../screens/PotRoom.tsx";

export const Route = createFileRoute("/pots/$potId/")({
  component: PotRoomRoute,
});

function PotRoomRoute() {
  return <PotRoom stage="waiting" />;
}
