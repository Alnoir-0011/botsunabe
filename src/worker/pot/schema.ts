import { sql } from "drizzle-orm";
import {
  check,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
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
    // 接続が全部切れた時刻。空は、接続中か、まだ離脱とみなさないこと。離脱判定（90秒）は、この時刻から数える
    offlineSince: integer("offline_since"),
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

// 煮込みの回数。煮込み直しは、焦げたラウンドに1回だけ
export const firstSimmerRun = 1;
export const resimmerRun = 2;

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
    // OpenAI へ送った回数。送る前に数えるのは、DO が再起動してアラームが再実行されても、1回の煮込みの上限（3回）を超えないため。
    // CHECK 制約にしないのは、SQLite では制約の追加が表の作り直しになり、外部キーの cascade で、割り当てと票が消えるため（上限は Pot が守る）
    simmerAttempts: integer("simmer_attempts").notNull().default(0),
    // 煮込みの回数（1が最初の煮込み、2が煮込み直し）。焦げたラウンドの煮込み直しを1回に限るための印。
    // round.status に「煮込み直しでも焦げた」を足さないのは、CHECK 制約の変更が表の作り直しになり、外部キーの cascade で、割り当てと票が消えるため。
    // CHECK 制約を付けないのも同じ理由（上限は Pot が守る）
    simmerRuns: integer("simmer_runs").notNull().default(firstSimmerRun),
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
    // 抜けた人の分をサーバーが代わりに引いたかの記録。F-20 が、投票する人から除くときに読む。画面にも通信にも出さない
    drawnByServer: integer("drawn_by_server", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [
    uniqueIndex("assignment_round_drawer_unique").on(table.roundId, table.drawerId),
    uniqueIndex("assignment_round_drawee_unique").on(table.roundId, table.draweeId),
    check("assignment_not_self", sql`${table.drawerId} <> ${table.draweeId}`),
  ],
);

// 引く人が選ぶ「位置」から、手札への対応。位置は並びの番号だけで、手札の ID は通信に載せない。
// ラウンドの開始時に保存するのは、再接続しても並びが変わらないようにするため。
// hand への外部キーに onDelete を付けないのは、assignment.drawn_hand_id と同じ理由
export const drawSlot = sqliteTable(
  "draw_slot",
  {
    assignmentId: text("assignment_id")
      .notNull()
      .references(() => assignment.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    handId: text("hand_id")
      .notNull()
      .references(() => hand.id),
  },
  (table) => [
    primaryKey({ columns: [table.assignmentId, table.position] }),
    uniqueIndex("draw_slot_assignment_hand_unique").on(table.assignmentId, table.handId),
    check("draw_slot_position_not_negative", sql`${table.position} >= 0`),
  ],
);

// 票の中身は確定前に通信へ載せず、確定後も、誰がどれに投票したかは返さない（秘匿性のルール）。確定後も消さないのは、同率1位の候補を求め直すため
export const seasoningVote = sqliteTable(
  "seasoning_vote",
  {
    roundId: text("round_id")
      .notNull()
      .references(() => round.id, { onDelete: "cascade" }),
    memberId: text("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    seasoning: text("seasoning", { enum: seasoningIds }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.roundId, table.memberId] }),
    check("seasoning_vote_values", sql`${table.seasoning} in (${sqlList(seasoningIds)})`),
  ],
);

// 一品は、実食（F-10）まで通信に載せない。card_usages は記録用で、プレイヤーには返さない。
// 配列を JSON の文字列で持つのは、一品を1行で読み書きし、項目ごとの検索がないため
export const dish = sqliteTable(
  "dish",
  {
    id: text("id").primaryKey(),
    roundId: text("round_id")
      .notNull()
      .references(() => round.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    tagline: text("tagline").notNull(),
    concept: text("concept").notNull(),
    cardUsages: text("card_usages").notNull(),
    coreFeatures: text("core_features").notNull(),
    yamiPoint: text("yami_point").notNull(),
    // default があるのは、この列を知らない前の版の Worker も、書き込めるようにするため
    contents: text("contents").notNull().default(""),
    promptVersion: text("prompt_version").notNull(),
    model: text("model").notNull(),
  },
  (table) => [uniqueIndex("dish_round_unique").on(table.roundId)],
);
