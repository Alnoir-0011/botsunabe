import { LoginButtons } from "../components/LoginButtons.tsx";
import { Screen } from "../components/Screen.tsx";
import { SessionGate } from "../components/SessionGate.tsx";

export function StashScreen() {
  return (
    <Screen title="手札置き場">
      <SessionGate>
        {(current) =>
          !current && (
            <>
              <p className="mt-4">札を貯めるには、ログインしてください。</p>
              <LoginButtons returnTo="/" />
            </>
          )
        }
      </SessionGate>
    </Screen>
  );
}
