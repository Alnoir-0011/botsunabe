import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "../lib/pageTitle.ts";
import { GuestRegisterScreen } from "../screens/GuestRegisterScreen.tsx";

export const Route = createFileRoute("/pots/$potId/register")({
  head: () => pageHead("札を持ち帰る"),
  component: GuestRegisterScreen,
});
