import { Hono } from "hono";
import { methodNotAllowed } from "hono/method-not-allowed";
import { handleError } from "./error-handler.ts";

export const app = new Hono<{ Bindings: Env }>().basePath("/api");

app.use(
  methodNotAllowed({
    app,
    onMethodNotAllowed: (c, methods) =>
      c.json({ error: "Method Not Allowed" }, 405, { Allow: methods.join(", ") }),
  }),
);
app.notFound((c) => c.json({ error: "Not Found" }, 404));
app.onError(handleError);

app.get("/health", (c) => c.json({ ok: true }));
