import { createMiddleware } from "hono/factory";
import { auth } from "./auth.ts";

export const requireUser = createMiddleware<{ Variables: { userId: string } }>(async (c, next) => {
  // ここで延長しないのは、延びた Cookie を返さないまま DB の期限だけが延び、
  // ブラウザの Cookie が先に切れるため。延長は get-session に任せる
  const session = await auth.api.getSession({
    headers: c.req.raw.headers,
    query: { disableRefresh: true },
  });
  if (!session) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  c.set("userId", session.user.id);
  await next();
});
