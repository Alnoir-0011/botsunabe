import { and, eq, getTableColumns, inArray, isNotNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import * as d1Schema from "../db/schema.ts";
import type { ClosingContext, ClosingStep } from "./closing.ts";
import { contentsOf } from "./dish-contents.ts";
import * as schema from "./schema.ts";

type D1Statement = Parameters<ReturnType<typeof drizzle>["batch"]>[0][number];

// D1 の束縛パラメーターは1クエリ100個まで。最大構成（4人×5ラウンド）の使われた札だけでちょうど100個になり、
// 列を1つ足すと超える。ローカルの miniflare は上限が緩く、テストでは気づけないので、半分で区切る
const maxBoundParameters = 50;

function chunkedByParameters<T>(table: SQLiteTable, rows: T[]): T[][] {
  const rowsPerStatement = Math.floor(
    maxBoundParameters / Object.keys(getTableColumns(table)).length,
  );
  const chunks: T[][] = [];
  for (let start = 0; start < rows.length; start += rowsPerStatement) {
    chunks.push(rows.slice(start, start + rowsPerStatement));
  }
  return chunks;
}

// 書き込みを batch の1回にするのは、記録が一部だけ残った状態で、鍋を削除しないため（D1 と DO をまたぐので、外部キー制約も効かない）。
// 行の id に DO 側の ID を使い、競合を無視するのは、失敗後の再試行で、同じ鍋をもう一度通っても二重にならないため
export const recordPot: ClosingStep = async ({ env, db, potId }: ClosingContext) => {
  const members = db
    .select({ id: schema.member.id, userId: schema.member.userId })
    .from(schema.member)
    .where(isNotNull(schema.member.userId))
    .all()
    .flatMap(({ id, userId }) => (userId === null ? [] : [{ id, userId }]));
  if (members.length === 0) {
    return;
  }

  const d1 = drizzle(env.DB, { schema: d1Schema });
  // アカウントが消えたユーザーを除くのは、外部キー違反で書き込み全体が失敗し続け、ほかの人の記録も残らなくなるため
  const existingUserIds = new Set(
    (
      await d1
        .select({ id: d1Schema.user.id })
        .from(d1Schema.user)
        .where(
          inArray(
            d1Schema.user.id,
            members.map(({ userId }) => userId),
          ),
        )
    ).map(({ id }) => id),
  );
  const recorded = members.filter(({ userId }) => existingUserIds.has(userId));
  if (recorded.length === 0) {
    return;
  }

  const dishes = db
    .select({
      id: schema.dish.id,
      roundNumber: schema.round.number,
      title: schema.dish.title,
      tagline: schema.dish.tagline,
      concept: schema.dish.concept,
      coreFeatures: schema.dish.coreFeatures,
      yamiPoint: schema.dish.yamiPoint,
      contents: schema.dish.contents,
    })
    .from(schema.dish)
    .innerJoin(schema.round, eq(schema.round.id, schema.dish.roundId))
    .all();

  // JS で絞らず、SQL の where で絞るのは、ほかの参加者やゲストの札の中身を、DO の外へ持ち出す配列に入れないため。
  // 手札の持ち主も照合するのは、引かれた本人の札だけを写し、他人の札の中身を残さないため
  const usedCards = db
    .select({
      dishId: schema.dish.id,
      memberId: schema.assignment.draweeId,
      title: schema.hand.title,
      description: schema.hand.description,
      reason: schema.hand.reason,
    })
    .from(schema.assignment)
    .innerJoin(schema.dish, eq(schema.dish.roundId, schema.assignment.roundId))
    .innerJoin(schema.hand, eq(schema.hand.id, schema.assignment.drawnHandId))
    .where(
      and(
        eq(schema.hand.memberId, schema.assignment.draweeId),
        inArray(
          schema.assignment.draweeId,
          recorded.map(({ id }) => id),
        ),
      ),
    )
    .all();

  const potStatement = d1
    .insert(d1Schema.potRecord)
    .values({ id: potId, closedAt: new Date() })
    .onConflictDoNothing();
  const rowStatements: D1Statement[] = [
    ...chunkedByParameters(
      d1Schema.memberRecord,
      recorded.map(({ id, userId }) => ({ id, potRecordId: potId, userId })),
    ).map((rows) => d1.insert(d1Schema.memberRecord).values(rows).onConflictDoNothing()),
    ...chunkedByParameters(
      d1Schema.dishRecord,
      dishes.map((dish) => ({ ...dish, contents: contentsOf(dish), potRecordId: potId })),
    ).map((rows) => d1.insert(d1Schema.dishRecord).values(rows).onConflictDoNothing()),
    ...chunkedByParameters(
      d1Schema.usedCardRecord,
      usedCards.map(({ dishId, memberId, title, description, reason }) => ({
        dishRecordId: dishId,
        memberRecordId: memberId,
        title,
        description,
        reason,
      })),
    ).map((rows) => d1.insert(d1Schema.usedCardRecord).values(rows).onConflictDoNothing()),
  ];
  await d1.batch([potStatement, ...rowStatements]);
};
