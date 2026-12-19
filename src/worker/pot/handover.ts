import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { potLimits } from "../../shared/pot-settings.ts";
import * as d1Schema from "../db/schema.ts";

export type HandoverCard = { id: string; title: string; description: string; reason: string };

// 札の id に手札の id を使い、競合を無視するのは、D1 への書き込みのあとで鍋の更新に失敗して再試行しても、同じ札が二重にならないため。
// 先に D1 へ書くのは、鍋の更新（ゲストをユーザーに差し替える）を先にすると、D1 の書き込みが失敗したとき、ゲストの Cookie が使えなくなり、やり直せないため。
// 書いたあとに持ち主を確かめるのは、競合を無視した結果、別のユーザーの札が同じ id で残っていても、書けたように見えてしまうため。
// 1文にまとめて batch にしないのは、手札の上限（7枚）× 6列が D1 の束縛パラメーターの上限（100個）に収まるため
export async function copyHandsToStash(
  env: Env,
  userId: string,
  hands: HandoverCard[],
): Promise<"copied" | "conflict"> {
  if (hands.length === 0) {
    return "copied";
  }
  if (hands.length > potLimits.handSize.max) {
    throw new Error("手札が上限を超えています");
  }
  const d1 = drizzle(env.DB, { schema: d1Schema });
  // 作成日時を手札の順にずらすのは、同じミリ秒の札が、S-01 の（作成日時、id）の並びで、id の順（ほぼ乱数）になるため
  const base = Date.now();
  await d1
    .insert(d1Schema.card)
    .values(
      hands.map((hand, index) => ({
        ...hand,
        ownerId: userId,
        createdAt: new Date(base + index),
      })),
    )
    .onConflictDoNothing();
  const owned = await d1
    .select({ id: d1Schema.card.id })
    .from(d1Schema.card)
    .where(
      and(
        eq(d1Schema.card.ownerId, userId),
        inArray(
          d1Schema.card.id,
          hands.map(({ id }) => id),
        ),
      ),
    );
  return owned.length === hands.length ? "copied" : "conflict";
}
