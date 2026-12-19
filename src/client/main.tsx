import "@fontsource/dela-gothic-one/400.css";
import "@fontsource/zen-kaku-gothic-new/400.css";
import "@fontsource/zen-kaku-gothic-new/700.css";
import "@fontsource/google-sans/latin-500.css";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { initAnalytics } from "./lib/analytics.ts";
import { createAppRouter } from "./router.ts";

const root = document.getElementById("root");
if (!root) {
  throw new Error("#root が見つかりません");
}

const router = createAppRouter();
initAnalytics(router, import.meta.env.VITE_GA_MEASUREMENT_ID);

createRoot(root).render(
  <StrictMode>
    <App router={router} />
  </StrictMode>,
);
