import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "../lib/pageTitle.ts";
import { rejectUnsafeId } from "../lib/rejectUnsafeId.ts";
import { PotRecordScreen } from "../screens/PotRecordScreen.tsx";

export const Route = createFileRoute("/_authed/history/$recordId")({
  beforeLoad: ({ params }) => rejectUnsafeId(params.recordId),
  head: () => pageHead("鍋の記録"),
  component: PotRecordScreen,
});
