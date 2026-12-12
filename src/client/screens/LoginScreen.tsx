import { getRouteApi } from "@tanstack/react-router";
import { LoginButtons } from "../components/LoginButtons.tsx";
import { Screen } from "../components/Screen.tsx";

const route = getRouteApi("/login");

export function LoginScreen() {
  const { returnTo } = route.useSearch();

  return (
    <Screen title="ログイン">
      <LoginButtons returnTo={returnTo ?? "/"} />
    </Screen>
  );
}
