import { createRouter, type RouterHistory } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen.ts";
import { ErrorScreen } from "./screens/ErrorScreen.tsx";

export function createAppRouter(history?: RouterHistory) {
  // 既定の fuzzy にしないのは、定義していない子の URL が親の経路の中に表示されるのを避けるため
  return createRouter({
    routeTree,
    history,
    notFoundMode: "root",
    defaultErrorComponent: ErrorScreen,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
