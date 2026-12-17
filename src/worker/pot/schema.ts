import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const pot = sqliteTable(
  "pot",
  {
    // 1つの DO に鍋は1つ。id を固定するのは、2行目を作れないようにするため
    id: integer("id").primaryKey(),
    inviteToken: text("invite_token").notNull(),
    capacity: integer("capacity").notNull(),
    rounds: integer("rounds").notNull(),
    handSize: integer("hand_size").notNull(),
    drawnCards: text("drawn_cards", { enum: ["keep", "remove"] }).notNull(),
    status: text("status", { enum: ["waiting", "playing", "finished"] })
      .notNull()
      .default("waiting"),
  },
  (table) => [
    check("pot_single_row", sql`${table.id} = 1`),
    check("pot_capacity_range", sql`${table.capacity} between 2 and 4`),
    check("pot_rounds_range", sql`${table.rounds} between 1 and 5`),
    check("pot_hand_size_range", sql`${table.handSize} between ${table.rounds} and 7`),
    // enum を型だけにしないのは、text の enum が SQL の制約にならず、alarm が status だけを頼りに削除するため
    check("pot_drawn_cards_values", sql`${table.drawnCards} in ('keep', 'remove')`),
    check("pot_status_values", sql`${table.status} in ('waiting', 'playing', 'finished')`),
  ],
);

export const member = sqliteTable(
  "member",
  {
    id: text("id").primaryKey(),
    // ゲストは空。ログインユーザーの ID は D1 にあり、外部キー制約はかからない
    userId: text("user_id"),
    nickname: text("nickname").notNull(),
    seat: integer("seat").notNull(),
    isHost: integer("is_host", { mode: "boolean" }).notNull(),
    // ゲストトークンそのものは持たない。漏れても、なりすませないようにするため
    guestTokenDigest: text("guest_token_digest"),
  },
  (table) => [
    check(
      "member_user_xor_guest",
      sql`(${table.userId} is null) <> (${table.guestTokenDigest} is null)`,
    ),
    uniqueIndex("member_seat_unique").on(table.seat),
    uniqueIndex("member_host_unique").on(table.isHost).where(sql`${table.isHost} = 1`),
    uniqueIndex("member_user_id_unique").on(table.userId),
    uniqueIndex("member_guest_token_digest_unique").on(table.guestTokenDigest),
  ],
);

export const hand = sqliteTable(
  "hand",
  {
    id: text("id").primaryKey(),
    memberId: text("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    sourceCardId: text("source_card_id"),
    title: text("title").notNull(),
    description: text("description").notNull(),
    reason: text("reason").notNull(),
  },
  (table) => [
    // 空の元の札どうしは別の札なので、重複とみなさない（SQLite の unique は null を区別する）
    uniqueIndex("hand_member_source_card_unique").on(table.memberId, table.sourceCardId),
  ],
);
