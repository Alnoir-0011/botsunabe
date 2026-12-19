import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { methodNotAllowed } from "hono/method-not-allowed";
import { apiHeaders } from "./api-headers.ts";
import { auth } from "./auth/auth.ts";
import { cards } from "./cards.ts";
import { handleError } from "./error-handler.ts";
import { history } from "./history.ts";
import { invites } from "./invites.ts";
import { pots } from "./pots.ts";

export const app = new Hono<{ Bindings: Env }>().basePath("/api");

app.use(apiHeaders);
app.use(
  methodNotAllowed({
    app,
    onMethodNotAllowed: (c, methods) =>
      c.json({ error: "Method Not Allowed" }, 405, { Allow: methods.join(", ") }),
  }),
);
app.use(csrf());
app.notFound((c) => c.json({ error: "Not Found" }, 404));
app.onError(handleError);

app.get("/health", (c) => c.json({ ok: true }));
app.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw));
app.route("/cards", cards);
app.route("/history", history);
app.route("/pots", pots);
app.route("/invites", invites);
