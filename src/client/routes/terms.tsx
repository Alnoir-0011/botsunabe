import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "../lib/pageTitle.ts";
import { TermsScreen } from "../screens/TermsScreen.tsx";

export const Route = createFileRoute("/terms")({
  head: () => pageHead("利用規約"),
  component: TermsScreen,
});
