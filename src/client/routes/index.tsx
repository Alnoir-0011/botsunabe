import { createFileRoute } from "@tanstack/react-router";
import { StashScreen } from "../screens/StashScreen.tsx";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { error?: string } =>
    search.error === undefined ? {} : { error: String(search.error) },
  component: StashScreen,
});
