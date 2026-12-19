import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "../lib/pageTitle.ts";
import { HistoryScreen } from "../screens/HistoryScreen.tsx";

export const Route = createFileRoute("/_authed/history/")({
  head: () => pageHead("履歴"),
  component: HistoryScreen,
});
