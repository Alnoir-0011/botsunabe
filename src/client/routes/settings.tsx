import { createFileRoute } from "@tanstack/react-router";
import { SettingsScreen } from "../screens/SettingsScreen.tsx";

export const Route = createFileRoute("/settings")({
  validateSearch: (search: Record<string, unknown>): { welcome?: true; error?: string } => ({
    ...(search.welcome === true ? { welcome: true as const } : {}),
    ...(search.error === undefined ? {} : { error: String(search.error) }),
  }),
  component: SettingsScreen,
});
