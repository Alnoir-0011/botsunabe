import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "../lib/pageTitle.ts";
import { StashScreen } from "../screens/StashScreen.tsx";

export const Route = createFileRoute("/_authed/cards")({
  head: () => pageHead("手札置き場"),
  component: StashScreen,
});
