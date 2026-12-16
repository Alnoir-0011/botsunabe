import { createFileRoute } from "@tanstack/react-router";
import { PotRoom } from "../screens/PotRoom.tsx";

export const Route = createFileRoute("/pots/$potId/")({
  component: PotRoomRoute,
});

function PotRoomRoute() {
  const { potId } = Route.useParams();
  return <PotRoom stage="waiting" potId={potId} />;
}
