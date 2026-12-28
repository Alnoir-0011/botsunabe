import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { user } from "./auth-schema.ts";

export * from "./auth-schema.ts";

export const card = sqliteTable(
  "card",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull(),
    reason: text("reason").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("card_owner_id_created_at_id_idx").on(table.ownerId, table.createdAt, table.id),
  ],
);

// id に鍋の DO の ID を使うのは、閉じる処理を再試行しても、同じ行へ書くだけで二重にならないため。
// 鍋は D1 の外にあるので、この id に外部キー制約はかからない
export const potRecord = sqliteTable("pot_record", {
  id: text("id").primaryKey(),
  closedAt: integer("closed_at", { mode: "timestamp_ms" }).notNull(),
});

// id に DO の member.id を使うのは、使われた札の記録を、DO の割り当てが持つ引かれた人の ID のまま結べるため
export const memberRecord = sqliteTable(
  "member_record",
  {
    id: text("id").primaryKey(),
    potRecordId: text("pot_record_id")
      .notNull()
      .references(() => potRecord.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("member_record_pot_record_id_user_id_unique").on(table.potRecordId, table.userId),
    index("member_record_user_id_idx").on(table.userId),
  ],
);

// card_usages、プロンプトの版、モデルを写さないのは、プレイヤーに見せない記録用の項目のため。id に DO の dish.id を使うのは、再試行で二重に書かないため。
// 配列（core_features）を JSON の文字列で持つのは、DO の dish と同じく、項目ごとの検索がないため
export const dishRecord = sqliteTable(
  "dish_record",
  {
    id: text("id").primaryKey(),
    potRecordId: text("pot_record_id")
      .notNull()
      .references(() => potRecord.id, { onDelete: "cascade" }),
    roundNumber: integer("round_number").notNull(),
    title: text("title").notNull(),
    tagline: text("tagline").notNull(),
    concept: text("concept").notNull(),
    coreFeatures: text("core_features").notNull(),
    yamiPoint: text("yami_point").notNull(),
    // default があるのは、この列を知らない前の版の Worker も、書き込めるようにするため
    contents: text("contents").notNull().default(""),
  },
  (table) => [
    uniqueIndex("dish_record_pot_record_id_round_number_unique").on(
      table.potRecordId,
      table.roundNumber,
    ),
  ],
);

// 札の中身を、持ち主の参加記録にだけ結ぶのは、ほかの人の札の中身を、ここに残さないため
export const usedCardRecord = sqliteTable(
  "used_card_record",
  {
    dishRecordId: text("dish_record_id")
      .notNull()
      .references(() => dishRecord.id, { onDelete: "cascade" }),
    memberRecordId: text("member_record_id")
      .notNull()
      .references(() => memberRecord.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull(),
    reason: text("reason").notNull(),
  },
  (table) => [primaryKey({ columns: [table.dishRecordId, table.memberRecordId] })],
);
