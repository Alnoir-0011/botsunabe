import { createFileRoute } from "@tanstack/react-router";
import { HistoryScreen } from "../screens/HistoryScreen.tsx";

export const Route = createFileRoute("/_authed/history/")({
  component: HistoryScreen,
});
