import { createFileRoute } from "@tanstack/react-router";
import { StashScreen } from "../screens/StashScreen.tsx";

export const Route = createFileRoute("/_authed/cards")({
  component: StashScreen,
});
