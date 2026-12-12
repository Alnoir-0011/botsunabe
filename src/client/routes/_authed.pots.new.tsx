import { createFileRoute } from "@tanstack/react-router";
import { OpenPotScreen } from "../screens/OpenPotScreen.tsx";

export const Route = createFileRoute("/_authed/pots/new")({
  component: OpenPotScreen,
});
