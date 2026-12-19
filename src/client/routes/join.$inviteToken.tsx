import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "../lib/pageTitle.ts";
import { rejectUnsafeId } from "../lib/rejectUnsafeId.ts";
import { JoinScreen } from "../screens/JoinScreen.tsx";

export const Route = createFileRoute("/join/$inviteToken")({
  beforeLoad: ({ params }) => rejectUnsafeId(params.inviteToken),
  head: () => pageHead("鍋に参加"),
  component: JoinScreen,
});
