import { Link } from "@tanstack/react-router";
import { Screen } from "../components/Screen.tsx";

export function NotFoundScreen() {
  return (
    <Screen title="ページがありません">
      <p className="mt-4">
        <Link to="/" className="underline">
          トップへ戻る
        </Link>
      </p>
    </Screen>
  );
}
