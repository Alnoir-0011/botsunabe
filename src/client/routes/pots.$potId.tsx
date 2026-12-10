import { createFileRoute, Outlet } from "@tanstack/react-router";
import { rejectUnsafeId } from "../lib/rejectUnsafeId.ts";

export const Route = createFileRoute("/pots/$potId")({
  beforeLoad: ({ params }) => rejectUnsafeId(params.potId),
  component: Outlet,
});
