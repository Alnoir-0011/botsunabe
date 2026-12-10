import { createFileRoute } from "@tanstack/react-router";
import { rejectUnsafeId } from "../lib/rejectUnsafeId.ts";
import { JoinScreen } from "../screens/JoinScreen.tsx";

export const Route = createFileRoute("/join/$inviteToken")({
  beforeLoad: ({ params }) => rejectUnsafeId(params.inviteToken),
  component: JoinScreen,
});
