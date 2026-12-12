import {
  createFileRoute,
  type ErrorComponentProps,
  redirect,
  useRouter,
} from "@tanstack/react-router";
import { Screen } from "../components/Screen.tsx";
import { SessionCheckFailed } from "../components/SessionCheckFailed.tsx";
import { fetchSession } from "../lib/fetchSession.ts";
import { SessionCheckError } from "../lib/SessionCheckError.ts";
import { toReturnTo } from "../lib/toReturnTo.ts";
import { ErrorScreen } from "../screens/ErrorScreen.tsx";

function AuthedErrorComponent({ error }: ErrorComponentProps) {
  const router = useRouter();
  if (!(error instanceof SessionCheckError)) {
    return <ErrorScreen />;
  }
  return (
    <Screen title="ログイン状態の確認">
      <SessionCheckFailed onRetry={() => router.invalidate()} />
    </Screen>
  );
}

export const Route = createFileRoute("/_authed")({
  beforeLoad: async ({ location }) => {
    const session = await fetchSession();
    if (!session) {
      throw redirect({ to: "/login", search: { returnTo: toReturnTo(location.href) } });
    }
  },
  errorComponent: AuthedErrorComponent,
});
