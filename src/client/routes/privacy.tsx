import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "../lib/pageTitle.ts";
import { PrivacyScreen } from "../screens/PrivacyScreen.tsx";

export const Route = createFileRoute("/privacy")({
  head: () => pageHead("プライバシーポリシー"),
  component: PrivacyScreen,
});
