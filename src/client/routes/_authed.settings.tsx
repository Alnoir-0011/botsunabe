import { createFileRoute } from "@tanstack/react-router";
import { SettingsScreen } from "../screens/SettingsScreen.tsx";

export const Route = createFileRoute("/_authed/settings")({
  validateSearch: (search: Record<string, unknown>): { welcome?: true } =>
    search.welcome === true ? { welcome: true } : {},
  component: SettingsScreen,
});
