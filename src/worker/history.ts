import { env } from "cloudflare:workers";
import { and, asc, count, desc, eq, inArray, lt, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { type HistoryPage, type PotRecordView, potRecordIdPattern } from "../shared/pot-record.ts";
import { requireUser } from "./auth/require-user.ts";
import * as schema from "./db/schema.ts";
import { contentsOf } from "./pot/dish-contents.ts";

const pageSize = 20;

// 閉じた日時（ミリ秒）と記録の ID の組にするのは、同じミリ秒に閉じた鍋があっても、並びと続きが決まるため
const cursorPattern = /^(\d{1,15})_([0-9a-f]{64})$/;

const getDb = () => drizzle(env.DB, { schema });

export const history = new Hono<{ Variables: { userId: string } }>()
  .use(requireUser)
  .get("/", async (c) => {
    const cursor = c.req.query("cursor");
    const [, closedAtMs, cursorId] =
      (cursor === undefined ? null : cursorPattern.exec(cursor)) ?? [];
    if (cursor !== undefined && (closedAtMs === undefined || cursorId === undefined)) {
      return c.json({ error: "Bad Request" }, 400);
    }
    const mine = eq(schema.memberRecord.userId, c.get("userId"));
    const db = getDb();
    const rows = await db
      .select({ id: schema.potRecord.id, closedAt: schema.potRecord.closedAt })
      .from(schema.memberRecord)
      .innerJoin(schema.potRecord, eq(schema.potRecord.id, schema.memberRecord.potRecordId))
      .where(
        closedAtMs !== undefined && cursorId !== undefined
          ? and(
              mine,
              or(
                lt(schema.potRecord.closedAt, new Date(Number(closedAtMs))),
                and(
                  eq(schema.potRecord.closedAt, new Date(Number(closedAtMs))),
                  lt(schema.potRecord.id, cursorId),
                ),
              ),
            )
          : mine,
      )
      .orderBy(desc(schema.potRecord.closedAt), desc(schema.potRecord.id))
      // 1件多く取るのは、続きがあるかを別の問い合わせなしで知るため
      .limit(pageSize + 1);
    // cursor の条件を含めないのは、total が何ページ目でも同じ総数でなければならないため
    const [totalRow] = await db.select({ total: count() }).from(schema.memberRecord).where(mine);
    const page = rows.slice(0, pageSize);
    const dishes =
      page.length === 0
        ? []
        : await db
            .select({
              potRecordId: schema.dishRecord.potRecordId,
              round: schema.dishRecord.roundNumber,
              title: schema.dishRecord.title,
            })
            .from(schema.dishRecord)
            .where(
              inArray(
                schema.dishRecord.potRecordId,
                page.map(({ id }) => id),
              ),
            )
            .orderBy(asc(schema.dishRecord.roundNumber));
    const last = page.at(-1);
    const body: HistoryPage = {
      records: page.map(({ id, closedAt }) => ({
        id,
        closedAt: closedAt.getTime(),
        dishes: dishes
          .filter((dish) => dish.potRecordId === id)
          .map(({ round, title }) => ({ round, title })),
      })),
      nextCursor: rows.length > pageSize && last ? `${last.closedAt.getTime()}_${last.id}` : null,
      total: totalRow?.total ?? 0,
    };
    return c.json(body);
  })
  .get("/:recordId", async (c) => {
    const recordId = c.req.param("recordId");
    const notFound = () => c.json({ error: "Not Found" }, 404);
    if (!potRecordIdPattern.test(recordId)) {
      return notFound();
    }
    const db = getDb();
    // 自分の参加記録で絞るので、他人の記録と存在しない記録は、どちらも空になり、区別がつかない
    const [mine] = await db
      .select({ memberRecordId: schema.memberRecord.id, closedAt: schema.potRecord.closedAt })
      .from(schema.memberRecord)
      .innerJoin(schema.potRecord, eq(schema.potRecord.id, schema.memberRecord.potRecordId))
      .where(
        and(
          eq(schema.memberRecord.potRecordId, recordId),
          eq(schema.memberRecord.userId, c.get("userId")),
        ),
      );
    if (!mine) {
      return notFound();
    }
    // 使われた札を、自分の参加記録で結ぶのは、ほかの人の札を、この問い合わせに現れさせないため。
    // 没になった理由を選ばないのは、S-10 が出さないため（D1 には残している）
    const rows = await db
      .select({
        round: schema.dishRecord.roundNumber,
        title: schema.dishRecord.title,
        tagline: schema.dishRecord.tagline,
        concept: schema.dishRecord.concept,
        coreFeatures: schema.dishRecord.coreFeatures,
        yamiPoint: schema.dishRecord.yamiPoint,
        contents: schema.dishRecord.contents,
        usedTitle: schema.usedCardRecord.title,
        usedDescription: schema.usedCardRecord.description,
      })
      .from(schema.dishRecord)
      .leftJoin(
        schema.usedCardRecord,
        and(
          eq(schema.usedCardRecord.dishRecordId, schema.dishRecord.id),
          eq(schema.usedCardRecord.memberRecordId, mine.memberRecordId),
        ),
      )
      .where(eq(schema.dishRecord.potRecordId, recordId))
      .orderBy(asc(schema.dishRecord.roundNumber));
    const view: PotRecordView = {
      id: recordId,
      closedAt: mine.closedAt.getTime(),
      dishes: rows.map((row) => ({
        round: row.round,
        title: row.title,
        tagline: row.tagline,
        concept: row.concept,
        coreFeatures: JSON.parse(row.coreFeatures) as string[],
        yamiPoint: row.yamiPoint,
        contents: contentsOf(row),
        usedCard:
          row.usedTitle === null
            ? null
            : { title: row.usedTitle, description: row.usedDescription ?? "" },
      })),
    };
    return c.json(view);
  });
