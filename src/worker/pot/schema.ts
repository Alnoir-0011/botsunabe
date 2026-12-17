import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { seasoningIds } from "../../shared/seasoning.ts";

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
    // アラームが鳴った時刻でなく、この列で削除を決める。アラームは1つしか置けず、ほかの用途（離脱判定など）で鳴っても、進行中の鍋を消さないため。
    // default があるのは、NOT NULL の列を既存の表へ足す ALTER TABLE が、default なしでは通らないため
    deleteAt: integer("delete_at").notNull().default(0),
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

export const roundStatuses = ["drawing", "simmering", "revealed", "burnt"] as const;

// 値を文字列で連結するので、' を含む値が紛れると SQL が壊れる。定数だけを渡す前提を、エスケープでなく例外で守る
const sqlList = (values: readonly string[]) =>
  sql.raw(
    values
      .map((value) => {
        if (!/^[A-Za-z]+$/.test(value)) {
          throw new Error(`CHECK 制約に使えない値です: ${value}`);
        }
        return `'${value}'`;
      })
      .join(", "),
  );

export const round = sqliteTable(
  "round",
  {
    id: text("id").primaryKey(),
    number: integer("number").notNull(),
    // 投票で決まるまで空。奉行が先に選ぶ方式にしないのは、札を引いた後に全員で決めるため
    seasoning: text("seasoning", { enum: seasoningIds }),
    status: text("status", { enum: roundStatuses }).notNull().default("drawing"),
  },
  (table) => [
    uniqueIndex("round_number_unique").on(table.number),
    check("round_number_positive", sql`${table.number} >= 1`),
    check("round_seasoning_values", sql`${table.seasoning} in (${sqlList(seasoningIds)})`),
    check("round_status_values", sql`${table.status} in (${sqlList(roundStatuses)})`),
  ],
);

export const assignment = sqliteTable(
  "assignment",
  {
    id: text("id").primaryKey(),
    roundId: text("round_id")
      .notNull()
      .references(() => round.id, { onDelete: "cascade" }),
    drawerId: text("drawer_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    draweeId: text("drawee_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    // onDelete を指定しないのは、手札の行を消して、引かれた記録を失う実装を、外部キー違反で気づけるようにするため。
    // 「消す」の鍋でも手札の行は消さず、どの手札が引かれたかをこの列から求める
    drawnHandId: text("drawn_hand_id").references(() => hand.id),
  },
  (table) => [
    uniqueIndex("assignment_round_drawer_unique").on(table.roundId, table.drawerId),
    uniqueIndex("assignment_round_drawee_unique").on(table.roundId, table.draweeId),
    check("assignment_not_self", sql`${table.drawerId} <> ${table.draweeId}`),
  ],
);
