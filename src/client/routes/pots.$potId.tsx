import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PotConnectionProvider } from "../components/PotConnectionProvider.tsx";
import { rejectUnsafeId } from "../lib/rejectUnsafeId.ts";

export const Route = createFileRoute("/pots/$potId")({
  beforeLoad: ({ params }) => rejectUnsafeId(params.potId),
  component: PotRouteLayout,
});

// 接続を親の経路に持たせるのは、子の経路（S-08 の登録の案内）へ移っても、つなぎ直さないため
function PotRouteLayout() {
  const { potId } = Route.useParams();
  return (
    <PotConnectionProvider potId={potId}>
      <Outlet />
    </PotConnectionProvider>
  );
}
