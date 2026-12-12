import { getRouteApi } from "@tanstack/react-router";
import { useCallback } from "react";
import { LoginButtons } from "../components/LoginButtons.tsx";
import { Screen } from "../components/Screen.tsx";
import { SessionGate } from "../components/SessionGate.tsx";
import { authClient } from "../lib/authClient.ts";
import { useLoginError } from "../lib/useLoginError.ts";

const route = getRouteApi("/");

export function StashScreen() {
  const { data: session } = authClient.useSession();
  const { error } = route.useSearch();
  const navigate = route.useNavigate();
  const clearError = useCallback(
    () => navigate({ to: ".", search: {}, replace: true }),
    [navigate],
  );
  const loginError = useLoginError(error, clearError, Boolean(session));

  return (
    <Screen title="手札置き場">
      <SessionGate>
        {(current) =>
          !current && (
            <>
              <p className="mt-4">札を貯めるには、ログインしてください。</p>
              <LoginButtons returnTo="/" errorCode={loginError} />
            </>
          )
        }
      </SessionGate>
    </Screen>
  );
}
