import { Hono } from "hono";
import { methodNotAllowed } from "hono/method-not-allowed";

export const app = new Hono<{ Bindings: Env }>().basePath("/api");

app.use(methodNotAllowed({ app }));

app.get("/health", (c) => c.json({ ok: true }));
