import { createFileRoute } from "@tanstack/react-router";
import { GuestRegisterScreen } from "../screens/GuestRegisterScreen.tsx";

export const Route = createFileRoute("/pots/$potId/register")({
  component: GuestRegisterScreen,
});
