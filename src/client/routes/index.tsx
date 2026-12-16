import { createFileRoute } from "@tanstack/react-router";
import { RootScreen } from "../screens/RootScreen.tsx";

export const Route = createFileRoute("/")({
  component: RootScreen,
});
