import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "../lib/pageTitle.ts";
import { OpenPotScreen } from "../screens/OpenPotScreen.tsx";

export const Route = createFileRoute("/pots/new")({
  head: () => pageHead("没鍋を開く"),
  component: OpenPotScreen,
});
