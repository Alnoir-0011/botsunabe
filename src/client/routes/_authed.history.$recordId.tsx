import { createFileRoute } from "@tanstack/react-router";
import { rejectUnsafeId } from "../lib/rejectUnsafeId.ts";
import { PotRecordScreen } from "../screens/PotRecordScreen.tsx";

export const Route = createFileRoute("/_authed/history/$recordId")({
  beforeLoad: ({ params }) => rejectUnsafeId(params.recordId),
  component: PotRecordScreen,
});
