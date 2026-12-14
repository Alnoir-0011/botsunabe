import { env } from "cloudflare:workers";
import { and, count, desc, eq, lt, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import { type CardInput, parseCard } from "../shared/card.ts";
import { requireUser } from "./auth/require-user.ts";
import * as schema from "./db/schema.ts";

const pageSize = 20;

// 札の3項目は、JSON のエスケープ（1文字が最大12バイト）を含めても4KB に収まるため、余裕を見て8KB。
// パースの前に断らないと、巨大な本文を全部メモリに読んでから検証で落とすことになる
const limitBody = bodyLimit({
  maxSize: 8 * 1024,
  onError: (c) => c.json({ error: "Content Too Large" }, 413),
});

const cardBody = z.strictObject({
  title: z.string(),
  description: z.string(),
  reason: z.string(),
});

// 作成日時（ミリ秒）と ID の組にするのは、同じミリ秒に作った札があっても、並びと続きが決まるため
const cursorPattern = /^(\d{1,15})_([0-9a-f-]{36})$/;

const toResponse = ({ id, title, description, reason }: typeof schema.card.$inferSelect) => ({
  id,
  title,
  description,
  reason,
});

const badRequest = (c: Context) => c.json({ error: "Bad Request" }, 400);

async function readCardInput(c: Context): Promise<CardInput | undefined> {
  // catch するのは、JSON として読めない本文で例外になり、400 でなく 500 になるため
  const body = await c.req.json().catch(() => undefined);
  const shape = cardBody.safeParse(body);
  if (!shape.success) {
    return undefined;
  }
  const parsed = parseCard(shape.data);
  return "card" in parsed ? parsed.card : undefined;
}

const getDb = () => drizzle(env.DB, { schema });

export const cards = new Hono<{ Variables: { userId: string } }>()
  .use(requireUser)
  .get("/", async (c) => {
    const cursor = c.req.query("cursor");
    const [, createdAtMs, cursorId] =
      (cursor === undefined ? null : cursorPattern.exec(cursor)) ?? [];
    if (cursor !== undefined && (createdAtMs === undefined || cursorId === undefined)) {
      return badRequest(c);
    }
    const owned = eq(schema.card.ownerId, c.get("userId"));
    const rows = await getDb()
      .select()
      .from(schema.card)
      .where(
        createdAtMs !== undefined && cursorId !== undefined
          ? and(
              owned,
              or(
                lt(schema.card.createdAt, new Date(Number(createdAtMs))),
                and(
                  eq(schema.card.createdAt, new Date(Number(createdAtMs))),
                  lt(schema.card.id, cursorId),
                ),
              ),
            )
          : owned,
      )
      .orderBy(desc(schema.card.createdAt), desc(schema.card.id))
      // 1件多く取るのは、続きがあるかを別の問い合わせなしで知るため
      .limit(pageSize + 1);
    // cursor の条件を含めないのは、total が何ページ目でも同じ総数でなければならないため
    const [totalRow] = await getDb().select({ total: count() }).from(schema.card).where(owned);
    const page = rows.slice(0, pageSize);
    const last = page.at(-1);
    return c.json({
      cards: page.map(toResponse),
      nextCursor: rows.length > pageSize && last ? `${last.createdAt.getTime()}_${last.id}` : null,
      total: totalRow?.total ?? 0,
    });
  })
  .post("/", limitBody, async (c) => {
    const input = await readCardInput(c);
    if (!input) {
      return badRequest(c);
    }
    const [created] = await getDb()
      .insert(schema.card)
      // id と ownerId を後ろに置くのは、input に余分なキーが紛れても、サーバーが決める値を上書きされないため
      .values({ ...input, id: crypto.randomUUID(), ownerId: c.get("userId") })
      .returning();
    return c.json({ card: toResponse(created as typeof schema.card.$inferSelect) }, 201);
  })
  .put("/:id", limitBody, async (c) => {
    const input = await readCardInput(c);
    if (!input) {
      return badRequest(c);
    }
    // 他人の札と存在しない札を同じ 404 にするのは、他人の札の存在を知らせないため
    const [updated] = await getDb()
      .update(schema.card)
      // input を丸ごと渡さないのは、余分なキーが紛れたとき、持ち主などを書き換えられないため
      .set({ title: input.title, description: input.description, reason: input.reason })
      .where(and(eq(schema.card.id, c.req.param("id")), eq(schema.card.ownerId, c.get("userId"))))
      .returning();
    return updated ? c.json({ card: toResponse(updated) }) : c.json({ error: "Not Found" }, 404);
  })
  .delete("/:id", async (c) => {
    const deleted = await getDb()
      .delete(schema.card)
      .where(and(eq(schema.card.id, c.req.param("id")), eq(schema.card.ownerId, c.get("userId"))))
      .returning({ id: schema.card.id });
    return deleted.length > 0 ? c.body(null, 204) : c.json({ error: "Not Found" }, 404);
  });
