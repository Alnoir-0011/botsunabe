import { DurableObject } from "cloudflare:workers";
import { and, count, desc, eq, isNotNull, isNull, max, sql } from "drizzle-orm";
import { type DrizzleSqliteDODatabase, drizzle } from "drizzle-orm/durable-sqlite";
import { migrate } from "drizzle-orm/durable-sqlite/migrator";
import type { CardInput } from "../shared/card.ts";
import type { HandCardView, UsedCardView } from "../shared/pot-hand.ts";
import { type PotServerMessage, pingMessage, pongMessage } from "../shared/pot-messages.ts";
import { isReadyToStart } from "../shared/pot-ready.ts";
import {
  type InviteStatus,
  type InviteView,
  type PotSettings,
  waitingTimeoutMinutes,
} from "../shared/pot-settings.ts";
import type {
  DishView,
  DrawProgress,
  PotProgress,
  PotView,
  RevealProgress,
  RoundResultView,
  SeasoningProgress,
} from "../shared/pot-view.ts";
import { type SeasoningId, seasoningIds } from "../shared/seasoning.ts";
import { closingSteps } from "./pot/closing.ts";
import { pickDerangement } from "./pot/derangement.ts";
import { buildDishContents, contentsOf } from "./pot/dish-contents.ts";
import { selectDrawableHandIds } from "./pot/drawable-hands.ts";
import { copyHandsToStash } from "./pot/handover.ts";
import { parseClientMessage } from "./pot/messages.ts";
import migrations from "./pot/migrations/migrations.js";
import { randomInt } from "./pot/random.ts";
import { recordPot } from "./pot/record-pot.ts";
import * as schema from "./pot/schema.ts";
import { shuffle } from "./pot/shuffle.ts";
import {
  type GeneratedDish,
  generateDish,
  maxSimmerAttempts,
  regenerateDishSafely,
  SimmerFailure,
  simmerUnexpectedErrorDelayMs,
} from "./pot/simmer.ts";
import type { SimmerCard } from "./pot/simmer-prompt.ts";
import { leadingSeasonings, tallySeasoning } from "./pot/tally.ts";
import { digestGuestToken, sameToken } from "./pot/tokens.ts";

// 開始されない鍋を放置しないための期限。参加や操作では延ばさない
export const waitingTimeoutMs = waitingTimeoutMinutes * 60 * 1000;

// 開始した鍋の上限。ゲストの Cookie（24時間）が切れると、その鍋に戻れる人がいなくなるため、それに合わせる。
// 開始しただけで消えない鍋を、未ログインで増やせると、DO と全員の札の中身が残り続けるため。
// この期限で消えるのは、結果に届かなかった鍋で、記録は作らない
export const playingTimeoutMs = 24 * 60 * 60 * 1000;

// 結果（S-07）になってから、鍋を閉じるまでの時間。接続だけが残る鍋を、DO に残し続けないため。
// 期限が来たら、閉じる前の処理を通してから削除する
export const finishedTimeoutMs = 60 * 60 * 1000;

// 結果の鍋で、全員の接続が切れてから閉じるまでの時間。再読み込みで閉じないことに加え、
// ゲストが OAuth でログインしに行って戻るまで（S-08）の間、接続が切れても、引き継ぎの前に閉じないための長さ
export const closeAfterAllLeftMs = 5 * 60 * 1000;

// 閉じる前の処理が失敗したとき、削除せずに、アラームでもう一度試すまでの時間
export const closeRetryDelayMs = 5 * 60 * 1000;

// 結果になってから、閉じる前の処理の再試行を諦めて、記録なしで削除するまでの時間。
// 上限がないと、D1 の不整合などで失敗し続ける鍋が、5分おきにアラームを鳴らして DO に残り続け、費用の上限を守れないため。
// 結果になった時点の書き込みが成功していれば、諦めた鍋も履歴に残る。残らないのは、その書き込みが失敗した分と、引き継ぎ（F-13）が足す分
export const closeGiveUpAfterMs = 24 * 60 * 60 * 1000;

// 引き継ぎの最中にアラームが鳴ったとき、閉じる処理を延ばす時間
export const claimInFlightRetryDelayMs = 1000;

// 接続が全部切れてから、サーバーが代わりに引くまでの時間（F-08）
export const absentAfterMs = 90 * 1000;

// 最後の生存確認（ping の自動応答）から、この時間たった接続は、生きているとみなさない。
// 閉じの通知を待たないのは、回線が黙って落ちた接続は、エッジが検知するまで残り、その間は離脱の印が付かず、鍋が止まるため。
// 画面の ping は25秒ごと。75秒にするのは、裏のタブでブラウザがタイマーを1分に1回まで遅らせても、生きている接続を切らないため
export const staleAfterMs = 75 * 1000;

export type PotParticipant =
  | { kind: "user"; userId: string; nickname: string }
  | { kind: "guest"; guestTokenDigest: string; nickname: string };

export type JoinResult = "joined" | "alreadyMember" | "full" | "started" | "notFound";

export type NewHandCard = CardInput & { sourceCardId: string | null };

export type AddHandResult =
  | { result: "added"; hand: HandCardView[] }
  | { result: "notFound" }
  | { result: "started" }
  | { result: "overLimit" };

export type UpdateHandResult =
  | { result: "updated"; sourceCardId: string | null; previous: CardInput; hand: HandCardView[] }
  | { result: "notFound" }
  | { result: "started" };

export type RemoveHandResult = "removed" | "notFound" | "started";

export type DrawResult = "drawn" | "notFound" | "notDrawing" | "alreadyDrawn" | "badPosition";

export type VoteResult = "voted" | "notFound" | "notVoting" | "alreadyVoted";

export type UsedCardResult =
  | { result: "found"; used: UsedCardView }
  | { result: "notFound" }
  | { result: "notRevealed" };

export type HandoverResult =
  | { result: "found"; titles: string[] }
  | { result: "notFound" }
  | { result: "notFinished" };

export type ClaimGuestResult =
  | { result: "claimed"; count: number }
  | { result: "notFound" }
  | { result: "notFinished" }
  | { result: "alreadyMember" }
  | { result: "conflict" }
  | { result: "failed" };

export type ResimmerResult = "started" | "notFound" | "forbidden" | "notResimmerable";

export type NextRoundResult = "advanced" | "finished" | "notFound" | "forbidden" | "notAdvanceable";

export type StartResult = "started" | "notFound" | "forbidden" | "notReady" | "alreadyStarted";

export type PotCredential = { userId?: string; guestToken?: string };

// DO へは Worker だけが届くので、利用者が付けたヘッダーは通らない。Worker は、確かめた値だけで要求を作り直して渡す
export const potUserIdHeader = "x-pot-user-id";
export const potGuestTokenHeader = "x-pot-guest-token";

type Member = typeof schema.member.$inferSelect;
type Round = typeof schema.round.$inferSelect;

// メモリに状態を持たず、休止から戻っても、印だけで SQLite から組み立て直せるようにする
type Attachment = {
  memberId: string;
  connectedAt: number;
  lastRefreshAt?: number;
  // 札を選んでいる最中か。接続の印に持つのは、休止から戻っても、接続が続く間は残り、接続が切れれば一緒に消えるため
  selecting?: boolean;
};

// 上限で新しい接続を断らないのは、回線が切れたまま閉じた通知が来ない古い接続が、サーバー側に残る間、つなぎ直す人が締め出されるため
const maxSocketsPerMember = 8;

// 選択中にする切り替えを捨てるのは、送り続けられて、全員への配信が増え続けないため。
// 間引きを参加者ごとにするのは、接続ごとだと、接続を8本開いた分だけ緩むため。
// 選択中をやめる切り替えは捨てない。捨てると、画面ではやめたのに、サーバーが選択中のまま残るため
const minSelectingIntervalMs = 500;

// refresh を捨てるのは、つないだあとの高頻度の送信が、DO の稼働時間とクエリを増やし続けるため
const minRefreshIntervalMs = 2000;

export class Pot extends DurableObject<Env> {
  private readonly db: DrizzleSqliteDODatabase<typeof schema>;
  // メモリに持つのは、休止で消えても、間引きが一度緩むだけで済むため
  private readonly selectingStartedAt = new Map<string, number>();
  // 試行を数える前後の保存が失敗したあとの待ち。メモリに持つのは、休止で消えても、待ちが短くなるだけで、試行の上限は保存した回数が守るため
  private simmerNotBefore = 0;
  // 閉じる前の処理が失敗したあとの待ち。メモリに持つのは、休止で消えても、待ちが短くなるだけで済むため（simmerNotBefore と同じ）。
  // 待ちを覚えるのは、離脱の印を付ける経路（markOffline）が scheduleAlarm を呼び、過去の期限へアラームを置き直して、再試行の間隔を縮めないため
  private closeNotBefore = 0;
  // 引き継ぎの最中の参加者 ID とユーザー ID。D1 の書き込みを待つ間は、同じ DO の別の呼び出しが割り込めるため、
  // 別のユーザーが同じゲストを引き継ぐ競合と、閉じる処理との競合を、メモリの印で防ぐ。休止で消えても、待ちの間は DO が起きているので足りる
  private readonly claimsInFlight = new Map<string, string>();
  // 閉じる処理の最中は、引き継ぎを受け付けない。D1 に札を書いたあとで、鍋が削除されるのを避けるため
  private closing = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db = drizzle(ctx.storage, { schema });
    ctx.blockConcurrencyWhile(() => migrate(this.db, migrations));
    // 自動応答にするのは、ping のたびに休止中の DO を起こさないため
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(pingMessage, pongMessage));
  }

  ping(): string {
    return "pong";
  }

  // 例外でなく結果で返すのは、DO の中で投げた例外が、呼び出し側の通信とは別に、未処理のエラーとして記録されるため
  async open(input: {
    inviteToken: string;
    settings: PotSettings;
    host: PotParticipant;
  }): Promise<"opened" | "alreadyOpened"> {
    const deleteAt = new Date(Date.now() + waitingTimeoutMs);
    const alreadyOpened = this.ctx.storage.transactionSync(() => {
      // 開き済みの鍋を断るのは、招待トークンが衝突したときに、他人の鍋を上書きしないため
      if (this.db.select().from(schema.pot).get()) {
        return true;
      }
      this.db
        .insert(schema.pot)
        .values({
          id: 1,
          inviteToken: input.inviteToken,
          ...input.settings,
          deleteAt: deleteAt.getTime(),
        })
        .run();
      this.db
        .insert(schema.member)
        .values({
          id: crypto.randomUUID(),
          userId: input.host.kind === "user" ? input.host.userId : null,
          nickname: input.host.nickname,
          seat: 0,
          isHost: true,
          guestTokenDigest: input.host.kind === "guest" ? input.host.guestTokenDigest : null,
        })
        .run();
      return false;
    });
    if (alreadyOpened) {
      return "alreadyOpened";
    }
    // 書き込みの直後に、await を挟まず呼ぶのは、Cloudflare がアラームの操作を他の storage の操作と同じ規則で扱い、
    // 同じ区間の書き込みとまとめて確定するため。間に await を入れると、鍋だけが残り、30分で消すアラームがない状態がありうる
    await this.ctx.storage.setAlarm(deleteAt);
    return "opened";
  }

  // ログイン中にゲストの Cookie へ落とさないのは、共用の端末に残った別人のゲストの Cookie で、その参加者として扱われるため。
  // ゲストの参加者とユーザーを結ぶ処理（F-13）は、この照合に頼らず、両方を明示的に受け取る専用の経路にする
  private async findMember(credential: PotCredential) {
    if (this.isClosingExpired()) {
      return undefined;
    }
    if (credential.userId !== undefined) {
      return this.db
        .select()
        .from(schema.member)
        .where(eq(schema.member.userId, credential.userId))
        .get();
    }
    if (credential.guestToken === undefined) {
      return undefined;
    }
    return this.findGuestMember(credential.guestToken);
  }

  // 閉じる期限を過ぎた結果の鍋に、参加者として入れないのは、閉じる前の処理が失敗し続けても、手札の中身が閲覧され続けないため
  private isClosingExpired(): boolean {
    const pot = this.db
      .select({ status: schema.pot.status, deleteAt: schema.pot.deleteAt })
      .from(schema.pot)
      .get();
    return pot?.status === "finished" && pot.deleteAt <= Date.now();
  }

  private async findGuestMember(guestToken: string) {
    return this.db
      .select()
      .from(schema.member)
      .where(eq(schema.member.guestTokenDigest, await digestGuestToken(guestToken)))
      .get();
  }

  private hostName(): string {
    return (
      this.db
        .select({ nickname: schema.member.nickname })
        .from(schema.member)
        .where(eq(schema.member.isHost, true))
        .get()?.nickname ?? ""
    );
  }

  private memberCount(): number {
    return this.db.select({ value: count() }).from(schema.member).get()?.value ?? 0;
  }

  // 割り当ては、引き終わりの集計にだけ読む（drawProgressOf）。実食まで誰にも返さないため、誰が誰の手札から引くかは返さない
  private progressOf(pot: typeof schema.pot.$inferSelect, viewer: Member): PotProgress {
    switch (pot.status) {
      case "waiting":
        return { stage: "waiting", round: null };
      case "finished": {
        const current = this.currentRound();
        if (!current) {
          throw new Error("終了した鍋にラウンドがありません");
        }
        return { stage: "result", round: { number: current.number }, results: this.resultsOf() };
      }
      case "playing": {
        const current = this.currentRound();
        if (!current) {
          throw new Error("開始した鍋にラウンドがありません");
        }
        const draw = this.drawProgressOf(current.id, viewer);
        const round = { number: current.number };
        switch (current.status) {
          case "drawing": {
            if (draw.drawnCount < draw.memberCount) {
              return { stage: "draw", round, draw };
            }
            return {
              stage: "seasoning",
              round,
              draw,
              seasoning: this.seasoningProgressOf(current, viewer),
            };
          }
          case "simmering":
          case "burnt":
          case "revealed": {
            const seasoning = this.seasoningProgressOf(current, viewer);
            if (seasoning.decided === null) {
              throw new Error("味付けが決まる前に煮込みの状態になっています");
            }
            const decided = { ...seasoning, decided: seasoning.decided };
            if (current.status === "revealed") {
              return {
                stage: "reveal",
                round,
                draw,
                seasoning: decided,
                reveal: this.revealOf(current.id),
              };
            }
            return {
              stage: "simmer",
              round,
              draw,
              seasoning: decided,
              simmer: {
                burnt: current.status === "burnt",
                resimmered: current.simmerRuns >= schema.resimmerRun,
              },
            };
          }
          default: {
            // ラウンドの状態を足したときに、ここで型の検査が失敗して、ビューへの対応付けを忘れないようにする
            const unknownStatus: never = current.status;
            throw new Error(`知らないラウンドの状態です: ${unknownStatus}`);
          }
        }
      }
      default: {
        // 進行状態を足したときに、ここで型の検査が失敗して、ビューへの対応付けを忘れないようにする
        const unknownStatus: never = pot.status;
        throw new Error(`知らない進行状態です: ${unknownStatus}`);
      }
    }
  }

  private currentRound() {
    return this.db
      .select({
        id: schema.round.id,
        number: schema.round.number,
        status: schema.round.status,
        seasoning: schema.round.seasoning,
        simmerRuns: schema.round.simmerRuns,
      })
      .from(schema.round)
      .orderBy(desc(schema.round.number))
      .get();
  }

  // 席ごとの引き終わりは返すが、誰の手札から引いたかは返さない。割り当てと手札の ID は通信に含めない
  private drawProgressOf(roundId: string, viewer: Member): DrawProgress {
    const assignments = this.db
      .select({
        id: schema.assignment.id,
        drawerId: schema.assignment.drawerId,
        drawnHandId: schema.assignment.drawnHandId,
        seat: schema.member.seat,
      })
      .from(schema.assignment)
      .innerJoin(schema.member, eq(schema.member.id, schema.assignment.drawerId))
      .where(eq(schema.assignment.roundId, roundId))
      .orderBy(schema.member.seat)
      .all();
    const mine = assignments.find(({ drawerId }) => drawerId === viewer.id);
    const hasDrawn = mine !== undefined && mine.drawnHandId !== null;
    const slotCount =
      mine === undefined || hasDrawn
        ? 0
        : (this.db
            .select({ value: count() })
            .from(schema.drawSlot)
            .where(eq(schema.drawSlot.assignmentId, mine.id))
            .get()?.value ?? 0);
    return {
      drawnCount: assignments.filter(({ drawnHandId }) => drawnHandId !== null).length,
      memberCount: assignments.length,
      hasDrawn,
      slotCount,
      // 席ごとに返すのは、誰が引き終わったかを画面に出すため。誰の手札から引いたかは含めない
      seats: assignments.map(({ drawerId, drawnHandId, seat }) => ({
        seat,
        hasDrawn: drawnHandId !== null,
        isSelecting: drawnHandId === null && this.isSelectingMember(drawerId),
      })),
    };
  }

  // 確定後も票を残すのは、同率1位の候補を、保存せずに求め直すため。誰がどれに投票したかは、確定後も返さない
  private seasoningProgressOf(
    round: Pick<Round, "id" | "seasoning">,
    viewer: Member,
  ): SeasoningProgress {
    const votes = this.db
      .select({
        memberId: schema.seasoningVote.memberId,
        seasoning: schema.seasoningVote.seasoning,
      })
      .from(schema.seasoningVote)
      .where(eq(schema.seasoningVote.roundId, round.id))
      .all();
    const votedIds = new Set(votes.map(({ memberId }) => memberId));
    const members = this.db
      .select({ id: schema.member.id, seat: schema.member.seat })
      .from(schema.member)
      .orderBy(schema.member.seat)
      .all();
    const decided = round.seasoning;
    return {
      votedCount: votes.length,
      memberCount: members.length,
      hasVoted: votedIds.has(viewer.id),
      seats: members.map(({ id, seat }) => ({ seat, hasVoted: votedIds.has(id) })),
      decided: decided === null ? null : this.decidedSeasoning(decided, votes),
    };
  }

  private decidedSeasoning(
    seasoning: SeasoningId,
    votes: { seasoning: SeasoningId }[],
  ): NonNullable<SeasoningProgress["decided"]> {
    const leaders = leadingSeasonings(votes.map((vote) => vote.seasoning));
    return {
      seasoning,
      lot: leaders.length > 1 ? { candidates: leaders } : null,
      tally: seasoningIds.map((id) => ({
        seasoning: id,
        votes: votes.filter((vote) => vote.seasoning === id).length,
      })),
    };
  }

  // 参加者ごとに組み立てるのは、全員に同じものを送ってクライアントで隠す作りにしないため
  private buildView(viewer: Member): PotView | null {
    const pot = this.db.select().from(schema.pot).get();
    if (!pot) {
      return null;
    }
    const members = this.db
      .select({
        id: schema.member.id,
        seat: schema.member.seat,
        nickname: schema.member.nickname,
        isHost: schema.member.isHost,
        handCount: count(schema.hand.id),
      })
      .from(schema.member)
      .leftJoin(schema.hand, eq(schema.hand.memberId, schema.member.id))
      .groupBy(schema.member.id)
      .orderBy(schema.member.seat)
      .all()
      // 開始後に全員の枚数を固定するのは、F-08 で引かれた札が手札から減ると、配信される枚数の変化から、誰の手札が引かれたかを推測できるため。
      // 開始できた時点で、全員の枚数は持ち込み枚数と同じ
      .map(({ id, handCount, ...member }) => ({
        ...member,
        handCount: pot.status === "waiting" ? handCount : pot.handSize,
        isMe: id === viewer.id,
      }));
    const common = {
      capacity: pot.capacity,
      rounds: pot.rounds,
      handSize: pot.handSize,
      members,
      ...this.progressOf(pot, viewer),
    };
    if (viewer.isHost) {
      return {
        role: "host",
        inviteToken: pot.inviteToken,
        drawnCards: pot.drawnCards,
        ...common,
      };
    }
    return { role: "member", ...common };
  }

  async getView(credential: PotCredential): Promise<PotView | null> {
    const member = await this.findMember(credential);
    return member ? this.buildView(member) : null;
  }

  private handOf(memberId: string): HandCardView[] {
    return (
      this.db
        .select({
          id: schema.hand.id,
          sourceCardId: schema.hand.sourceCardId,
          title: schema.hand.title,
          description: schema.hand.description,
          reason: schema.hand.reason,
        })
        .from(schema.hand)
        .where(eq(schema.hand.memberId, memberId))
        // rowid で並べるのは、持ち込んだ順に見せるため。手札に作成日時の列は持たない
        .orderBy(sql`rowid`)
        .all()
    );
  }

  async getHand(credential: PotCredential): Promise<HandCardView[] | null> {
    const member = await this.findMember(credential);
    return member ? this.handOf(member.id) : null;
  }

  // 枚数の確認から追加までを1回の同期処理にするのは、同時の持ち込みで持ち込み枚数を超えないようにするため。
  // 超えるときに一部だけ追加しないのは、どの札が入ったかを呼び出し側が知る手段を増やさないため。
  // 追加後の手札を返すのは、呼び出し側が取り直すために、参加者の照合をもう1回通さないため
  async addHand(credential: PotCredential, cards: NewHandCard[]): Promise<AddHandResult> {
    const member = await this.findMember(credential);
    if (!member) {
      return { result: "notFound" };
    }
    let inserted = 0;
    const result = this.ctx.storage.transactionSync((): AddHandResult => {
      const pot = this.db.select().from(schema.pot).get();
      if (!pot) {
        return { result: "notFound" };
      }
      if (pot.status !== "waiting") {
        return { result: "started" };
      }
      const current = this.db
        .select({ sourceCardId: schema.hand.sourceCardId })
        .from(schema.hand)
        .where(eq(schema.hand.memberId, member.id))
        .all();
      // 持ち込み済みの元の札を無視するのは、再送や二重クリックで、同じ札が二重に入ったり、エラーになったりしないため
      const seen = new Set(current.flatMap(({ sourceCardId }) => sourceCardId ?? []));
      const fresh = cards.filter(({ sourceCardId }) => {
        if (sourceCardId === null) {
          return true;
        }
        const isNew = !seen.has(sourceCardId);
        seen.add(sourceCardId);
        return isNew;
      });
      if (current.length + fresh.length > pot.handSize) {
        return { result: "overLimit" };
      }
      for (const card of fresh) {
        this.db
          .insert(schema.hand)
          .values({
            id: crypto.randomUUID(),
            memberId: member.id,
            sourceCardId: card.sourceCardId,
            title: card.title,
            description: card.description,
            reason: card.reason,
          })
          .run();
      }
      inserted = fresh.length;
      return { result: "added", hand: this.handOf(member.id) };
    });
    // 何も入らなかったときに配信しないのは、全員の状態が変わらないため
    if (inserted > 0) {
      this.broadcast();
    }
    return result;
  }

  // 元の札の ID と更新前の中身を返すのは、手札置き場の札を、変えた項目だけ更新するのが Worker の役割で、DO は D1 を読み書きしないため。
  // 配信しないのは、手札の枚数が変わらず、中身は WebSocket に載せないため
  async updateHand(
    credential: PotCredential,
    handId: string,
    card: CardInput,
  ): Promise<UpdateHandResult> {
    const member = await this.findMember(credential);
    if (!member) {
      return { result: "notFound" };
    }
    return this.ctx.storage.transactionSync((): UpdateHandResult => {
      const pot = this.db.select().from(schema.pot).get();
      if (!pot) {
        return { result: "notFound" };
      }
      if (pot.status !== "waiting") {
        return { result: "started" };
      }
      const own = and(eq(schema.hand.id, handId), eq(schema.hand.memberId, member.id));
      const before = this.db.select().from(schema.hand).where(own).get();
      if (!before) {
        return { result: "notFound" };
      }
      this.db
        .update(schema.hand)
        .set({ title: card.title, description: card.description, reason: card.reason })
        .where(own)
        .run();
      return {
        result: "updated",
        sourceCardId: before.sourceCardId,
        previous: { title: before.title, description: before.description, reason: before.reason },
        hand: this.handOf(member.id),
      };
    });
  }

  async removeHand(credential: PotCredential, handId: string): Promise<RemoveHandResult> {
    const member = await this.findMember(credential);
    if (!member) {
      return "notFound";
    }
    const result = this.ctx.storage.transactionSync((): RemoveHandResult => {
      const pot = this.db.select().from(schema.pot).get();
      if (!pot) {
        return "notFound";
      }
      if (pot.status !== "waiting") {
        return "started";
      }
      const removed = this.db
        .delete(schema.hand)
        .where(and(eq(schema.hand.id, handId), eq(schema.hand.memberId, member.id)))
        .returning({ id: schema.hand.id })
        .all();
      return removed.length > 0 ? "removed" : "notFound";
    });
    if (result === "removed") {
      this.broadcast();
    }
    return result;
  }

  // 条件の確認から状態の更新までを1回の同期処理にするのは、手札の取り消しと同時に開始されて、手札が足りないまま始まらないようにするため。
  // 奉行かどうかを先に見るのは、奉行以外に、手札がそろっているかどうかを知らせないため
  async start(credential: PotCredential): Promise<StartResult> {
    const member = await this.findMember(credential);
    if (!member) {
      return "notFound";
    }
    if (!member.isHost) {
      return "forbidden";
    }
    const deleteAt = new Date(Date.now() + playingTimeoutMs);
    const result = this.ctx.storage.transactionSync((): StartResult => {
      const pot = this.db.select().from(schema.pot).get();
      if (!pot) {
        return "notFound";
      }
      if (pot.status !== "waiting") {
        return "alreadyStarted";
      }
      const handCounts = this.db
        .select({ value: count(schema.hand.id) })
        .from(schema.member)
        .leftJoin(schema.hand, eq(schema.hand.memberId, schema.member.id))
        .groupBy(schema.member.id)
        .all();
      const ready = isReadyToStart({
        handCounts: handCounts.map(({ value }) => value),
        capacity: pot.capacity,
        handSize: pot.handSize,
      });
      if (!ready) {
        return "notReady";
      }
      this.db.update(schema.pot).set({ status: "playing", deleteAt: deleteAt.getTime() }).run();
      this.createRound(1);
      return "started";
    });
    if (result === "started") {
      // finally で配信するのは、setAlarm が失敗しても、開始を確定した鍋の状態を全員に届けるため。
      // アラームが置けなくても、削除の期限は deleteAt に確定しているので、古い30分のアラームが鳴っても、alarm() が期限まで張り直す
      try {
        // 書き込みの直後に、await を挟まず呼ぶ理由は、open() と同じ。
        // 開始の直後から、接続のない人の離脱判定（90秒）が始まるので、削除の期限だけでなく、その期限も見て置く
        await this.scheduleAlarm();
      } finally {
        this.broadcast();
      }
    }
    return result;
  }

  // 開始、次のラウンドへの遷移と同じ transactionSync の中で呼ぶのは、ラウンドと割り当てが揃わない状態を残さないため
  private createRound(number: number) {
    const members = this.db
      .select({ id: schema.member.id })
      .from(schema.member)
      .orderBy(schema.member.seat)
      .all();
    const draweeIndexes = pickDerangement(members.length, randomInt);
    const roundId = crypto.randomUUID();
    this.db.insert(schema.round).values({ id: roundId, number }).run();
    const drawnCards = this.db.select().from(schema.pot).get()?.drawnCards ?? "keep";
    const drawnHandIds = this.drawnHandIds();
    members.forEach((drawer, index) => {
      const draweeIndex = draweeIndexes[index];
      const drawee = draweeIndex === undefined ? undefined : members[draweeIndex];
      if (!drawee) {
        throw new Error("assignment out of range");
      }
      const assignmentId = crypto.randomUUID();
      this.db
        .insert(schema.assignment)
        .values({ id: assignmentId, roundId, drawerId: drawer.id, draweeId: drawee.id })
        .run();
      this.createDrawSlots({ assignmentId, draweeId: drawee.id, drawnCards, drawnHandIds });
    });
    this.restartAbsenceClock();
  }

  // 接続のない人の離脱の時計を、今から数え直す。切断の通知だけに頼ると、一度も接続しなかった人の分が、数えられないまま残るため。
  // 古い印を残さないのは、ラウンドの開始や結果への遷移の直後に、過ぎた期限でアラームが鳴り、鍋が進んだり閉じたりするため
  private restartAbsenceClock(): void {
    const now = Date.now();
    for (const { id } of this.db.select({ id: schema.member.id }).from(schema.member).all()) {
      if (!this.hasLiveSocket(id)) {
        this.db
          .update(schema.member)
          .set({ offlineSince: now })
          .where(eq(schema.member.id, id))
          .run();
      }
    }
  }

  private drawnHandIds(): Set<string> {
    return new Set(
      this.db
        .select({ drawnHandId: schema.assignment.drawnHandId })
        .from(schema.assignment)
        .where(isNotNull(schema.assignment.drawnHandId))
        .all()
        .flatMap(({ drawnHandId }) => drawnHandId ?? []),
    );
  }

  // 位置と手札の対応を、ラウンドの開始時に保存するのは、再接続しても並びが変わらず、引く人が選んだ位置が同じ札を指すため。
  // 並べ替えは割り当てと同じ乱数（crypto）で行う。手札の行の順（持ち込んだ順）のままだと、持ち主が並びを予測できる
  private createDrawSlots(input: {
    assignmentId: string;
    draweeId: string;
    drawnCards: "keep" | "remove";
    drawnHandIds: ReadonlySet<string>;
  }) {
    const handIds = this.db
      .select({ id: schema.hand.id })
      .from(schema.hand)
      .where(eq(schema.hand.memberId, input.draweeId))
      .orderBy(sql`rowid`)
      .all()
      .map(({ id }) => id);
    const drawable = selectDrawableHandIds({
      drawnCards: input.drawnCards,
      handIds,
      drawnHandIds: input.drawnHandIds,
    });
    shuffle(drawable, randomInt).forEach((handId, position) => {
      this.db
        .insert(schema.drawSlot)
        .values({ assignmentId: input.assignmentId, position, handId })
        .run();
    });
  }

  // 引く操作は、位置だけを受け取る。どの手札かは、サーバーの対応表だけが知る。
  // 引き済みの確認を位置の確認より先にするのは、二重クリックの再送が、位置の誤りでなく引き済みになるため
  async draw(credential: PotCredential, position: number): Promise<DrawResult> {
    const member = await this.findMember(credential);
    if (!member) {
      return "notFound";
    }
    const result = this.ctx.storage.transactionSync((): DrawResult => {
      const pot = this.db.select().from(schema.pot).get();
      if (!pot) {
        return "notFound";
      }
      const round = this.currentRound();
      if (pot.status !== "playing" || !round || round.status !== "drawing") {
        return "notDrawing";
      }
      const mine = this.db
        .select()
        .from(schema.assignment)
        .where(
          and(eq(schema.assignment.roundId, round.id), eq(schema.assignment.drawerId, member.id)),
        )
        .get();
      if (!mine) {
        return "notDrawing";
      }
      if (mine.drawnHandId !== null) {
        return "alreadyDrawn";
      }
      const slot = this.db
        .select()
        .from(schema.drawSlot)
        .where(
          and(eq(schema.drawSlot.assignmentId, mine.id), eq(schema.drawSlot.position, position)),
        )
        .get();
      if (!slot) {
        return "badPosition";
      }
      this.db
        .update(schema.assignment)
        .set({ drawnHandId: slot.handId })
        .where(and(eq(schema.assignment.id, mine.id), isNull(schema.assignment.drawnHandId)))
        .run();
      if (this.allDrawn(round.id)) {
        this.startVotingGrace(Date.now());
      }
      return "drawn";
    });
    if (result === "drawn") {
      // 引いた人の選択中を下ろしてから配信するのは、配信された状態に「引き終わったのに選択中」が残らないため
      this.clearSelecting(member.id);
      this.broadcast();
      await this.scheduleAlarmQuietly();
    }
    return result;
  }

  // 奉行かどうかを先に見るのは、開始と同じく、奉行以外に、ラウンドの状態を知らせないため。
  // 焦げていない、煮込み直し済み、開始前の理由を分けないのは、引く操作と同じ方針。
  // 煮込み直しに別の上限を持たず、試行の回数を戻して同じ処理を通すのは、takeSimmerAttempt の判定を増やさないため。
  // 1ラウンドの OpenAI の呼び出しは、最大2回（最初の煮込みと煮込み直し）になる
  async resimmer(credential: PotCredential): Promise<ResimmerResult> {
    const member = await this.findMember(credential);
    if (!member) {
      return "notFound";
    }
    if (!member.isHost) {
      return "forbidden";
    }
    const result = this.ctx.storage.transactionSync((): ResimmerResult => {
      const pot = this.db.select().from(schema.pot).get();
      const round = this.currentRound();
      if (pot?.status !== "playing" || !round) {
        return "notResimmerable";
      }
      const updated = this.db
        .update(schema.round)
        .set({ status: "simmering", simmerAttempts: 0, simmerRuns: schema.resimmerRun })
        .where(
          and(
            eq(schema.round.id, round.id),
            eq(schema.round.status, "burnt"),
            eq(schema.round.simmerRuns, schema.firstSimmerRun),
          ),
        )
        .returning({ id: schema.round.id })
        .all();
      return updated.length > 0 ? "started" : "notResimmerable";
    });
    if (result === "started") {
      this.broadcast();
      await this.scheduleAlarmQuietly();
    }
    return result;
  }

  // 次のラウンドへ進めるのは、一品が出た（実食）か、煮込み直しでも焦げて一品なしで確定したラウンドだけ。
  // 二重クリックの再送は、新しいラウンドが引く段階なので、「進めない」の 409 になり、ラウンドを飛ばさない。
  // 最終ラウンドのあとは、新しいラウンドを作らず、結果（finished）にして、閉じるまでの期限を置き直す
  async nextRound(credential: PotCredential): Promise<NextRoundResult> {
    const member = await this.findMember(credential);
    if (!member) {
      return "notFound";
    }
    if (!member.isHost) {
      return "forbidden";
    }
    const result = this.ctx.storage.transactionSync((): NextRoundResult => {
      const pot = this.db.select().from(schema.pot).get();
      const round = this.currentRound();
      // 期限を過ぎた鍋を進めないのは、アラームが鳴る前に結果へ移すと、記録を作らずに消えるはずの鍋が、閉じる処理を通って延命されるため
      if (pot?.status !== "playing" || !round || pot.deleteAt <= Date.now()) {
        return "notAdvanceable";
      }
      const settled =
        round.status === "revealed" ||
        (round.status === "burnt" && round.simmerRuns >= schema.resimmerRun);
      if (!settled) {
        return "notAdvanceable";
      }
      if (round.number < pot.rounds) {
        this.createRound(round.number + 1);
        return "advanced";
      }
      this.db
        .update(schema.pot)
        .set({ status: "finished", deleteAt: Date.now() + finishedTimeoutMs })
        .run();
      this.restartAbsenceClock();
      return "finished";
    });
    if (result === "advanced" || result === "finished") {
      // 配信を先にするのは、アラームを張れなくても、遷移を確定した鍋の状態を全員に届けるため
      this.broadcast();
      await this.scheduleAlarmQuietly();
    }
    if (result === "finished") {
      // await するのは、書き込みの失敗をログに残すまでを、この呼び出しの中で終えるため。D1 が遅いと奉行の応答が待たされるが、
      // waitUntil に回すと、DO が書き込みの途中で休止し、失敗を握りつぶしたまま気づけない恐れがある
      await this.recordPotQuietly();
    }
    return result;
  }

  // 結果になった時点で履歴に残すのは、閉じる（全員が離れて5分後など）まで待つと、結果画面から「履歴」へ移っても、鍋が載っていないため。
  // 閉じる前の処理にも同じ書き込みを残すのは、結果のあとに引き継がれたゲストの分を足し、ここでの書き込みの失敗をやり直すため（書き込みは冪等）。
  // 失敗しても 500 にしないのは、結果への遷移は確定済みで、再送が 409 になるため
  private async recordPotQuietly(): Promise<void> {
    try {
      await recordPot({ env: this.env, potId: this.ctx.id.toString(), db: this.db });
    } catch (error) {
      console.error("record failed", error instanceof Error ? error.name : "unknown");
    }
  }

  // 呼ぶのは alarm だけで、同時に2回動くことはない。1つでも失敗したら例外を投げ、削除しない
  private async closePot(): Promise<void> {
    this.closing = true;
    try {
      for (const step of closingSteps()) {
        await step({ env: this.env, potId: this.ctx.id.toString(), db: this.db });
      }
      await this.deleteEverything("closed");
      this.closeNotBefore = 0;
    } finally {
      this.closing = false;
    }
  }

  // 投票済みの確認を引き済みの確認より先にするのは、確定前の二重クリックの再送が、「投票済み」の 409 になるため。
  // 確定のあとは round.status が simmering になるので、再送は「投票できない」の 409 になる
  async vote(credential: PotCredential, seasoning: SeasoningId): Promise<VoteResult> {
    const member = await this.findMember(credential);
    if (!member) {
      return "notFound";
    }
    const result = this.ctx.storage.transactionSync((): VoteResult => {
      const pot = this.db.select().from(schema.pot).get();
      if (!pot) {
        return "notFound";
      }
      const round = this.currentRound();
      if (pot.status !== "playing" || !round || round.status !== "drawing") {
        return "notVoting";
      }
      const alreadyVoted = this.db
        .select({ memberId: schema.seasoningVote.memberId })
        .from(schema.seasoningVote)
        .where(
          and(
            eq(schema.seasoningVote.roundId, round.id),
            eq(schema.seasoningVote.memberId, member.id),
          ),
        )
        .get();
      if (alreadyVoted) {
        return "alreadyVoted";
      }
      if (round.seasoning !== null || !this.allDrawn(round.id)) {
        return "notVoting";
      }
      this.db
        .insert(schema.seasoningVote)
        .values({ roundId: round.id, memberId: member.id, seasoning })
        .run();
      this.settleSeasoning(round, Date.now());
      return "voted";
    });
    if (result === "voted") {
      this.broadcast();
      await this.scheduleAlarmQuietly();
    }
    return result;
  }

  private allDrawn(roundId: string): boolean {
    return (
      this.db
        .select({ value: count() })
        .from(schema.assignment)
        .where(and(eq(schema.assignment.roundId, roundId), isNull(schema.assignment.drawnHandId)))
        .get()?.value === 0
    );
  }

  // 離脱の印から90秒たち、かつ接続が戻っていない人。印だけで判定しないのは、印は新しい接続でしか消えず、
  // 同じ接続のまま ping が再開した人（裏のタブから戻った人）を、抜けた人として扱ってしまうため
  private isAbsent(memberId: string, offlineSince: number | null, now: number): boolean {
    return (
      offlineSince !== null && offlineSince + absentAfterMs <= now && !this.hasLiveSocket(memberId)
    );
  }

  // 最後の1人が引き終わった時点から、離脱の時計を数え直す。
  // 引く段階の離脱の印を引き継ぐと、投票の段階の始まりと同時に除かれ、1票だけで確定してしまうため
  private startVotingGrace(now: number): void {
    const marked = this.db
      .select({ id: schema.member.id })
      .from(schema.member)
      .where(isNotNull(schema.member.offlineSince))
      .all();
    for (const { id } of marked) {
      this.db
        .update(schema.member)
        .set({ offlineSince: this.hasLiveSocket(id) ? null : now })
        .where(eq(schema.member.id, id))
        .run();
    }
  }

  // 投票待ちの人が0で、1票以上あるときに確定する。transactionSync の中で呼ぶこと。
  // 0票で確定しないのは、全員が除かれた状態で確定すると、戻った人が投票できなくなるため
  private settleSeasoning(round: Pick<Round, "id" | "seasoning">, now: number): boolean {
    if (round.seasoning !== null) {
      return false;
    }
    const votes = this.db
      .select({
        memberId: schema.seasoningVote.memberId,
        seasoning: schema.seasoningVote.seasoning,
      })
      .from(schema.seasoningVote)
      .where(eq(schema.seasoningVote.roundId, round.id))
      .all();
    const voted = new Set(votes.map(({ memberId }) => memberId));
    const notVoted = this.db
      .select({ id: schema.member.id, offlineSince: schema.member.offlineSince })
      .from(schema.member)
      .all()
      .filter(({ id }) => !voted.has(id));
    for (const { id, offlineSince } of notVoted) {
      // 印を消すのは、残すと、過ぎた期限でアラームが即座に鳴り続けるため
      if (offlineSince !== null && offlineSince + absentAfterMs <= now && this.hasLiveSocket(id)) {
        this.db
          .update(schema.member)
          .set({ offlineSince: null })
          .where(eq(schema.member.id, id))
          .run();
      }
    }
    if (votes.length === 0) {
      return false;
    }
    if (notVoted.some(({ id, offlineSince }) => !this.isAbsent(id, offlineSince, now))) {
      return false;
    }
    const seasoning = tallySeasoning(
      votes.map((vote) => vote.seasoning),
      randomInt,
    );
    // 味付けと煮込みの開始を同じ書き込みにするのは、味付けが決まったのに、煮込みが始まらない状態を残さないため
    this.db
      .update(schema.round)
      .set({ seasoning, status: "simmering" })
      .where(and(eq(schema.round.id, round.id), isNull(schema.round.seasoning)))
      .run();
    return true;
  }

  // 抜けた人が投票待ちのまま残ると、全員が投票するまで確定できないため、アラームでも確かめる
  private settleSeasoningForAbsentMembers(now: number): boolean {
    return this.ctx.storage.transactionSync(() => {
      const pot = this.db.select().from(schema.pot).get();
      const round = this.currentRound();
      if (pot?.status !== "playing" || !round || round.status !== "drawing") {
        return false;
      }
      return this.allDrawn(round.id) && this.settleSeasoning(round, now);
    });
  }

  // 除かれた人を投票待ちに数えないのは、その人の過ぎた期限にアラームを置くと、鳴り続けるため。
  // 引く段階では、期限を過ぎた人の分をアラームが引くので、除かない
  private waitingMembers(roundId: string): { memberId: string; offlineSince: number | null }[] {
    const undrawn = this.db
      .select({ memberId: schema.member.id, offlineSince: schema.member.offlineSince })
      .from(schema.assignment)
      .innerJoin(schema.member, eq(schema.member.id, schema.assignment.drawerId))
      .where(and(eq(schema.assignment.roundId, roundId), isNull(schema.assignment.drawnHandId)))
      .all();
    if (undrawn.length > 0) {
      return undrawn;
    }
    const voted = new Set(
      this.db
        .select({ memberId: schema.seasoningVote.memberId })
        .from(schema.seasoningVote)
        .where(eq(schema.seasoningVote.roundId, roundId))
        .all()
        .map(({ memberId }) => memberId),
    );
    const now = Date.now();
    return this.db
      .select({ memberId: schema.member.id, offlineSince: schema.member.offlineSince })
      .from(schema.member)
      .all()
      .filter(
        ({ memberId, offlineSince }) =>
          !voted.has(memberId) && !this.isAbsent(memberId, offlineSince, now),
      );
  }

  private isSelectingSocket(ws: WebSocket): boolean {
    try {
      return (ws.deserializeAttachment() as Attachment | null)?.selecting === true;
    } catch {
      return false;
    }
  }

  // 閉じかけの接続や、生存確認が途絶えた接続を数えないのは、選択中が残り続けないため
  private isSelectingMember(memberId: string): boolean {
    return this.ctx
      .getWebSockets(memberId)
      .some((ws) => this.isLive(ws) && this.isSelectingSocket(ws));
  }

  private clearSelecting(memberId: string): void {
    for (const ws of this.ctx.getWebSockets(memberId)) {
      const attachment = ws.deserializeAttachment() as Attachment | null;
      if (attachment?.selecting) {
        ws.serializeAttachment({ ...attachment, selecting: false } satisfies Attachment);
      }
    }
  }

  // 選べるのは、自分の分をまだ引いていない間だけ。ほかのときに送られても、状態を変えず、配信もしない
  private canSelect(memberId: string): boolean {
    const pot = this.db.select().from(schema.pot).get();
    const round = this.currentRound();
    if (pot?.status !== "playing" || !round || round.status !== "drawing") {
      return false;
    }
    const mine = this.db
      .select({ drawnHandId: schema.assignment.drawnHandId })
      .from(schema.assignment)
      .where(and(eq(schema.assignment.roundId, round.id), eq(schema.assignment.drawerId, memberId)))
      .get();
    return mine !== undefined && mine.drawnHandId === null;
  }

  private setSelecting(ws: WebSocket, attachment: Attachment, selecting: boolean): void {
    if ((attachment.selecting ?? false) === selecting) {
      return;
    }
    const { memberId } = attachment;
    const wasSelecting = this.isSelectingMember(memberId);
    if (selecting) {
      if (!this.canSelect(memberId)) {
        return;
      }
      if (!wasSelecting) {
        const now = Date.now();
        const startedAt = this.selectingStartedAt.get(memberId);
        if (startedAt !== undefined && now - startedAt < minSelectingIntervalMs) {
          return;
        }
        this.selectingStartedAt.set(memberId, now);
      }
    }
    ws.serializeAttachment({ ...attachment, selecting } satisfies Attachment);
    // 参加者として変わったときだけ配信するのは、同じ人の別の接続の切り替えで、全員への配信が増えないため
    if (this.isSelectingMember(memberId) !== wasSelecting) {
      this.broadcast();
    }
  }

  // 接続してから、または ping の自動応答があってから、最後に生きていると分かった時刻
  private lastSeenAt(ws: WebSocket): number {
    let connectedAt = 0;
    try {
      connectedAt = (ws.deserializeAttachment() as Attachment | null)?.connectedAt ?? 0;
    } catch {}
    return Math.max(connectedAt, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0);
  }

  private isLive(ws: WebSocket, now = Date.now()): boolean {
    return ws.readyState === WebSocket.READY_STATE_OPEN && now - this.lastSeenAt(ws) < staleAfterMs;
  }

  // webSocketClose の時点で、閉じる接続が一覧に残るかは、実行環境の実装に任せない。readyState と呼び出し元の接続で除く
  private hasLiveSocket(memberId: string, except?: WebSocket): boolean {
    const now = Date.now();
    return this.ctx.getWebSockets(memberId).some((ws) => ws !== except && this.isLive(ws, now));
  }

  // 閉じの通知が来ないまま、生存確認が途絶えた接続だけの人にも、離脱の印を付ける。通知だけに頼ると、黙って落ちた接続の人の分が引かれない
  private markStaleMembersOffline(now: number): boolean {
    if (this.db.select().from(schema.pot).get()?.status === "finished") {
      return this.markWithoutLiveSocket(
        this.db
          .select({ memberId: schema.member.id, offlineSince: schema.member.offlineSince })
          .from(schema.member)
          .all(),
        now,
      );
    }
    const round = this.currentRound();
    if (round?.status !== "drawing" || round.seasoning !== null) {
      return false;
    }
    return this.markWithoutLiveSocket(this.waitingMembers(round.id), now);
  }

  private markWithoutLiveSocket(
    members: { memberId: string; offlineSince: number | null }[],
    now: number,
  ): boolean {
    let marked = false;
    for (const { memberId } of members.filter(({ offlineSince }) => offlineSince === null)) {
      if (!this.hasLiveSocket(memberId)) {
        this.db
          .update(schema.member)
          .set({ offlineSince: now })
          .where(eq(schema.member.id, memberId))
          .run();
        marked = true;
      }
    }
    return marked;
  }

  // 接続が全部切れた人の分を、90秒たったあとにサーバーが代わりに引く。
  // 接続が戻っていた人は、離脱の印を消すだけにする。印を残すと、過ぎた期限でアラームが即座に鳴り続けるため
  private drawForAbsentMembers(now: number): boolean {
    return this.ctx.storage.transactionSync(() => {
      const pot = this.db.select().from(schema.pot).get();
      const round = this.currentRound();
      if (pot?.status !== "playing" || !round || round.status !== "drawing") {
        return false;
      }
      const due = this.db
        .select({
          assignmentId: schema.assignment.id,
          memberId: schema.member.id,
          offlineSince: schema.member.offlineSince,
        })
        .from(schema.assignment)
        .innerJoin(schema.member, eq(schema.member.id, schema.assignment.drawerId))
        .where(
          and(
            eq(schema.assignment.roundId, round.id),
            isNull(schema.assignment.drawnHandId),
            isNotNull(schema.member.offlineSince),
          ),
        )
        .all()
        .filter(({ offlineSince }) => offlineSince !== null && offlineSince + absentAfterMs <= now);
      let drew = false;
      for (const { assignmentId, memberId } of due) {
        if (this.hasLiveSocket(memberId)) {
          this.db
            .update(schema.member)
            .set({ offlineSince: null })
            .where(eq(schema.member.id, memberId))
            .run();
          continue;
        }
        const slots = this.db
          .select({ handId: schema.drawSlot.handId })
          .from(schema.drawSlot)
          .where(eq(schema.drawSlot.assignmentId, assignmentId))
          .all();
        if (slots.length === 0) {
          // 印を消すのは、残すと、過ぎた期限でアラームが即座に鳴り続けるため
          this.db
            .update(schema.member)
            .set({ offlineSince: null })
            .where(eq(schema.member.id, memberId))
            .run();
          continue;
        }
        const picked = slots[randomInt(slots.length)];
        if (!picked) {
          continue;
        }
        this.db
          .update(schema.assignment)
          .set({ drawnHandId: picked.handId, drawnByServer: true })
          .where(and(eq(schema.assignment.id, assignmentId), isNull(schema.assignment.drawnHandId)))
          .run();
        drew = true;
      }
      if (drew && this.allDrawn(round.id)) {
        this.startVotingGrace(now);
      }
      return drew;
    });
  }

  // 置けるアラームは1つなので、削除の期限と、次の離脱判定の期限の早いほうに置く
  private nextAlarmAt(pot: typeof schema.pot.$inferSelect): number {
    const round = this.currentRound();
    // 煮込みの待ちは、すぐ鳴らす。投票の HTTP リクエストの中で OpenAI を待たず、アラームの中で呼ぶため。
    // simmerNotBefore までは待つのは、保存に失敗した直後に、ほかの経路の張り直しが、アラームを今に戻さないため
    if (pot.status === "playing" && this.hasPendingSimmer()) {
      return Math.max(Date.now(), this.simmerNotBefore);
    }
    if (pot.status === "finished") {
      return this.nextFinishedAlarmAt(pot);
    }
    if (
      pot.status !== "playing" ||
      !round ||
      round.status !== "drawing" ||
      round.seasoning !== null
    ) {
      return pot.deleteAt;
    }
    const waiting = this.waitingMembers(round.id);
    const now = Date.now();
    return Math.min(
      pot.deleteAt,
      ...waiting.flatMap(({ memberId, offlineSince }) => {
        if (offlineSince !== null) {
          return [offlineSince + absentAfterMs];
        }
        const staleAt = this.staleCheckAt(memberId, now);
        return staleAt === undefined ? [] : [staleAt];
      }),
    );
  }

  // 生存確認が途絶える時刻に鳴らすのは、閉じの通知が来ない接続を、alarm() が離脱として見つけるため。
  // 1秒の下限を置くのは、すでに途絶えているときに、アラームが続けて鳴らないため
  private staleCheckAt(memberId: string, now: number): number | undefined {
    const lastSeen = this.ctx
      .getWebSockets(memberId)
      .filter((ws) => ws.readyState === WebSocket.READY_STATE_OPEN)
      .map((ws) => this.lastSeenAt(ws));
    return lastSeen.length === 0
      ? undefined
      : Math.max(Math.max(...lastSeen) + staleAfterMs, now + 1000);
  }

  // 結果の鍋は、閉じる期限と、全員が離れた時刻（最後の人が離れてから closeAfterAllLeftMs）の早いほうで閉じる。
  // 接続のある人がいる間は、その生存確認が途絶える時刻に鳴らし、黙って落ちた接続を、alarm() が離脱として見つける
  private nextFinishedAlarmAt(pot: typeof schema.pot.$inferSelect): number {
    const now = Date.now();
    const times = [pot.deleteAt];
    let leftAt = 0;
    let everyoneLeft = true;
    const members = this.db
      .select({ id: schema.member.id, offlineSince: schema.member.offlineSince })
      .from(schema.member)
      .all();
    for (const { id, offlineSince } of members) {
      if (offlineSince !== null && !this.hasLiveSocket(id)) {
        leftAt = Math.max(leftAt, offlineSince);
        continue;
      }
      everyoneLeft = false;
      // 接続がなく印もない人は、すぐ鳴らして印を付ける。付かないままだと、全員が離れた判定に入らない
      times.push(this.staleCheckAt(id, now) ?? now + 1000);
    }
    if (everyoneLeft && members.length > 0) {
      times.push(leftAt + closeAfterAllLeftMs);
    }
    return Math.max(Math.min(...times), this.closeNotBefore);
  }

  // 失敗を呼び出し元へ返さないのは、書き込みは確定済みで、500 を返すと、再送が 409 になり、画面が選び直しを促すため。
  // 1回やり直すのは、投票で煮込みが始まるとき、このアラームが煮込みを起こす唯一の手段で、張れないと、置いてあるアラームが鳴るまで煮込みが始まらないため。
  // それでも張れなかったアラームは、すでに置いてあるアラームが鳴ったときに、alarm() が張り直す
  private async scheduleAlarmQuietly(): Promise<void> {
    for (const lastTry of [false, true]) {
      try {
        await this.scheduleAlarm();
        return;
      } catch (error) {
        if (lastTry) {
          console.error("scheduleAlarm failed", error instanceof Error ? error.name : "unknown");
        }
      }
    }
  }

  // 書き込みの直後に await を挟まず setAlarm を呼ぶため、この関数は await の前に setAlarm へ届くように保つ（open() と同じ理由）
  private async scheduleAlarm(): Promise<void> {
    const pot = this.db.select().from(schema.pot).get();
    if (pot) {
      await this.ctx.storage.setAlarm(this.nextAlarmAt(pot));
    }
  }

  // 呼び出し側が DO の名前に使っていても照合するのは、potId だけを知る人に、奉行名と人数を返さないようにするため
  getInvite(inviteToken: string): Omit<InviteView, "potId"> | null {
    const pot = this.db.select().from(schema.pot).get();
    if (!pot || !sameToken(inviteToken, pot.inviteToken)) {
      return null;
    }
    const memberCount = this.memberCount();
    const status: InviteStatus =
      pot.status !== "waiting" ? "started" : memberCount >= pot.capacity ? "full" : "open";
    return { hostName: this.hostName(), capacity: pot.capacity, memberCount, status };
  }

  // 参加済みの確認から追加までを1回の同期処理にするのは、同時の参加で定員を超えないようにするため
  async join(input: { inviteToken: string; participant: PotParticipant }): Promise<JoinResult> {
    const { participant } = input;
    const existing =
      participant.kind === "user"
        ? eq(schema.member.userId, participant.userId)
        : eq(schema.member.guestTokenDigest, participant.guestTokenDigest);
    const result = this.ctx.storage.transactionSync((): JoinResult => {
      const pot = this.db.select().from(schema.pot).get();
      if (!pot || !sameToken(input.inviteToken, pot.inviteToken)) {
        return "notFound";
      }
      // 開始後と満員より先に見るのは、参加済みの人が、開始後や満員のあとに開き直しても、部屋へ戻れるようにするため
      if (this.db.select().from(schema.member).where(existing).get()) {
        return "alreadyMember";
      }
      if (pot.status !== "waiting") {
        return "started";
      }
      if (this.memberCount() >= pot.capacity) {
        return "full";
      }
      const lastSeat =
        this.db
          .select({ value: max(schema.member.seat) })
          .from(schema.member)
          .get()?.value ?? -1;
      this.db
        .insert(schema.member)
        .values({
          id: crypto.randomUUID(),
          userId: participant.kind === "user" ? participant.userId : null,
          nickname: participant.nickname,
          seat: lastSeat + 1,
          isHost: false,
          guestTokenDigest: participant.kind === "guest" ? participant.guestTokenDigest : null,
        })
        .run();
      return "joined";
    });
    if (result === "joined") {
      this.broadcast();
    }
    return result;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return Response.json({ error: "Upgrade Required" }, { status: 426 });
    }
    const member = await this.findMember({
      userId: request.headers.get(potUserIdHeader) ?? undefined,
      guestToken: request.headers.get(potGuestTokenHeader) ?? undefined,
    });
    if (!member) {
      return Response.json({ error: "Not Found" }, { status: 404 });
    }
    this.closeOldestSocketIfFull(member.id);
    if (member.offlineSince !== null) {
      this.db
        .update(schema.member)
        .set({ offlineSince: null })
        .where(eq(schema.member.id, member.id))
        .run();
    }
    const { 0: client, 1: server } = new WebSocketPair();
    // accept() でなく acceptWebSocket() にするのは、接続を持ったまま DO を休止させるため
    this.ctx.acceptWebSocket(server, [member.id]);
    server.serializeAttachment({
      memberId: member.id,
      connectedAt: Date.now(),
    } satisfies Attachment);
    this.sendState(server);
    await this.recoverSimmerAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  // つなぎ直しで張り直すのは、煮込み直しや投票でアラームを張れなかったとき、焦げの間に置いた削除の期限（最大24時間後）のアラームしか残らず、煮込みが始まらないため。
  // 回復の手段を接続にするのは、画面が、配信が届かないときにつなぎ直す（useRetryWhenStuck）ため
  private async recoverSimmerAlarm(): Promise<void> {
    if (!this.hasPendingSimmer()) {
      return;
    }
    const pot = this.db.select().from(schema.pot).get();
    if (pot?.status !== "playing") {
      return;
    }
    const alarmAt = await this.ctx.storage.getAlarm();
    if (alarmAt === null || alarmAt > this.nextAlarmAt(pot)) {
      await this.scheduleAlarmQuietly();
    }
  }

  private closeOldestSocketIfFull(memberId: string): void {
    const sockets = this.ctx.getWebSockets(memberId);
    if (sockets.length < maxSocketsPerMember) {
      return;
    }
    const connectedAt = (ws: WebSocket) =>
      (ws.deserializeAttachment() as Attachment | null)?.connectedAt ?? 0;
    const oldest = sockets.reduce((a, b) => (connectedAt(b) < connectedAt(a) ? b : a));
    this.closeQuietly(oldest, 1008, "too many connections");
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const parsed = parseClientMessage(message);
    if ("error" in parsed) {
      ws.close(parsed.error === "tooBig" ? 1009 : 1008, "invalid message");
      return;
    }
    const attachment = ws.deserializeAttachment() as Attachment | null;
    if (parsed.message.type === "selecting") {
      if (attachment) {
        this.setSelecting(ws, attachment, parsed.message.selecting);
      }
      return;
    }
    if (attachment) {
      const now = Date.now();
      if (
        attachment.lastRefreshAt !== undefined &&
        now - attachment.lastRefreshAt < minRefreshIntervalMs
      ) {
        return;
      }
      ws.serializeAttachment({ ...attachment, lastRefreshAt: now } satisfies Attachment);
    }
    this.sendState(ws);
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    // 閉じ返さないと、古い互換性日付では、接続が閉じかけのまま残る。1005 と 1006 は送れない値なので、正常終了に置き換える
    this.closeQuietly(ws, code === 1005 || code === 1006 ? 1000 : code, "closed");
    await this.onSocketGone(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws);
  }

  // 離脱の印は、開始後の鍋にだけ付ける。待合では、接続が切れても何も困らず、開始のときに接続のない人へ付けるため
  private async onSocketGone(ws: WebSocket): Promise<void> {
    // 選択中の接続が閉じたら、全員に知らせる。閉じかけの接続は isSelectingMember が数えないので、配信すれば消える
    const wasSelecting = this.isSelectingSocket(ws);
    try {
      await this.markOffline(ws);
    } finally {
      if (wasSelecting) {
        this.broadcast();
      }
    }
  }

  private async markOffline(ws: WebSocket): Promise<void> {
    const memberId = this.ctx.getTags(ws)[0];
    if (memberId === undefined || this.hasLiveSocket(memberId, ws)) {
      return;
    }
    const pot = this.db.select().from(schema.pot).get();
    if (pot?.status !== "playing" && pot?.status !== "finished") {
      return;
    }
    this.db
      .update(schema.member)
      .set({ offlineSince: Date.now() })
      .where(and(eq(schema.member.id, memberId), isNull(schema.member.offlineSince)))
      .run();
    await this.scheduleAlarm();
  }

  broadcast(): void {
    const messages = new Map<string, string | null>();
    for (const ws of this.ctx.getWebSockets()) {
      // 接続ごとに握りつぶすのは、1つの接続の失敗で、参加の確定済みの join() が失敗したり、ほかの参加者への配信が止まったりしないため。
      // 取りこぼしても、つなぎ直したときに全体が届く
      try {
        this.sendState(ws, messages);
      } catch (error) {
        console.error("broadcast failed", error instanceof Error ? error.name : "unknown");
        this.closeQuietly(ws, 1011, "broadcast failed");
      }
    }
  }

  private stateMessage(memberId: string | undefined): string | null {
    const member = memberId
      ? this.db.select().from(schema.member).where(eq(schema.member.id, memberId)).get()
      : undefined;
    const view = member ? this.buildView(member) : null;
    return view ? JSON.stringify({ type: "state", view } satisfies PotServerMessage) : null;
  }

  private sendState(ws: WebSocket, messages = new Map<string, string | null>()): void {
    const memberId = (ws.deserializeAttachment() as Attachment | null)?.memberId;
    let message = memberId === undefined ? null : messages.get(memberId);
    if (message === undefined && memberId !== undefined) {
      message = this.stateMessage(memberId);
      messages.set(memberId, message);
    }
    if (!message) {
      ws.close(1008, "not a member");
      return;
    }
    try {
      ws.send(message);
    } catch {
      this.closeQuietly(ws, 1011, "send failed");
    }
  }

  // 閉じ済みの接続への close が例外になりうるため。呼び出し元の処理を止めない
  private closeQuietly(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {}
  }

  private hasPendingSimmer(): boolean {
    const round = this.currentRound();
    if (round?.status !== "simmering") {
      return false;
    }
    const dish = this.db
      .select({ id: schema.dish.id })
      .from(schema.dish)
      .where(eq(schema.dish.roundId, round.id))
      .get();
    return dish === undefined;
  }

  // 実食（revealed）になるのは一品を保存したときだけなので、一品がない状態は作れない。
  // 割り当てと札の中身（手札）は読まない
  private revealOf(roundId: string): RevealProgress {
    const dish = this.db.select().from(schema.dish).where(eq(schema.dish.roundId, roundId)).get();
    if (!dish) {
      throw new Error("実食の段階なのに、一品がありません");
    }
    return { dish: this.dishViewOf(dish) };
  }

  private dishViewOf(dish: typeof schema.dish.$inferSelect): DishView {
    return {
      title: dish.title,
      tagline: dish.tagline,
      concept: dish.concept,
      coreFeatures: JSON.parse(dish.coreFeatures) as string[],
      yamiPoint: dish.yamiPoint,
      contents: contentsOf(dish),
    };
  }

  // 一品がないラウンドは、煮込み直しでも焦げて確定したもの。割り当てと札の中身（手札）は読まない
  private resultsOf(): RoundResultView[] {
    const dishes = new Map(
      this.db
        .select()
        .from(schema.dish)
        .all()
        .map((dish) => [dish.roundId, dish]),
    );
    return this.db
      .select({
        id: schema.round.id,
        number: schema.round.number,
        seasoning: schema.round.seasoning,
      })
      .from(schema.round)
      .orderBy(schema.round.number)
      .all()
      .map(({ id, number, seasoning }) => {
        if (seasoning === null) {
          throw new Error("味付けが決まらないまま、結果になっています");
        }
        const dish = dishes.get(id);
        return {
          round: number,
          seasoning,
          dish: dish ? { title: dish.title, tagline: dish.tagline } : null,
        };
      });
  }

  // 実食の前には返さない（引かれた札の中身は、鍋の中では誰にも返さない）。
  // 返すのは、自分の手札から引かれた1枚だけで、誰が引いたかは含めない。WebSocket でなく HTTP で、リクエストごとに照合して返す
  async getUsedCard(credential: PotCredential): Promise<UsedCardResult> {
    const member = await this.findMember(credential);
    if (!member) {
      return { result: "notFound" };
    }
    const round = this.currentRound();
    if (round?.status !== "revealed") {
      return { result: "notRevealed" };
    }
    const card = this.db
      .select({
        title: schema.hand.title,
        description: schema.hand.description,
        reason: schema.hand.reason,
      })
      .from(schema.assignment)
      .innerJoin(schema.hand, eq(schema.hand.id, schema.assignment.drawnHandId))
      .where(
        and(
          eq(schema.assignment.roundId, round.id),
          eq(schema.assignment.draweeId, member.id),
          // 手札の持ち主も照合するのは、引ける札を決める draw_slot の作り方が変わっても、他人の札を返さないため
          eq(schema.hand.memberId, member.id),
        ),
      )
      .get();
    return card
      ? { result: "found", used: { ...card, round: round.number } }
      : { result: "notRevealed" };
  }

  // ログイン中のセッションを見ないのは、ログイン後の S-08 でも、同じゲストの Cookie で、引き継ぐ前の札を見せるため。
  // WebSocket に載せないのは、接続のときの1回の認証だけで、札の中身を流さないため
  async getHandover(guestToken: string): Promise<HandoverResult> {
    const member = this.isClosingExpired() ? undefined : await this.findGuestMember(guestToken);
    if (!member) {
      return { result: "notFound" };
    }
    if (
      this.db.select({ status: schema.pot.status }).from(schema.pot).get()?.status !== "finished"
    ) {
      return { result: "notFinished" };
    }
    return { result: "found", titles: this.handsOf(member.id).map(({ title }) => title) };
  }

  // 引かれた札も引かれなかった札も、手札の行は消えていないので、すべて写す。
  // 印を取るまでに await を挟まないのは、確認と印の間に別の呼び出しが入ると、同じゲストを2人のユーザーが引き継げるため。
  // 差し替えのときに、ゲストのダイジェストで絞るのは、印がメモリだけで、休止で消えても、通るのを1回だけにするため
  async claimGuest(input: { userId: string; guestToken: string }): Promise<ClaimGuestResult> {
    const member = this.isClosingExpired()
      ? undefined
      : await this.findGuestMember(input.guestToken);
    if (!member || this.closing) {
      return { result: "notFound" };
    }
    if (
      this.db.select({ status: schema.pot.status }).from(schema.pot).get()?.status !== "finished"
    ) {
      return { result: "notFinished" };
    }
    if (
      this.claimsInFlight.has(member.id) ||
      this.db
        .select({ id: schema.member.id })
        .from(schema.member)
        .where(eq(schema.member.userId, input.userId))
        .get()
    ) {
      return { result: "alreadyMember" };
    }
    this.claimsInFlight.set(member.id, input.userId);
    try {
      return await this.claimGuestMember(member, input.userId);
    } finally {
      this.claimsInFlight.delete(member.id);
    }
  }

  private async claimGuestMember(member: Member, userId: string): Promise<ClaimGuestResult> {
    const hands = this.handsOf(member.id);
    // 例外にしないのは、DO の中で投げた例外が、呼び出し側とは別に、未処理のエラーとして記録され、
    // Drizzle のエラーのメッセージに含まれる札の文が、ログに出るため。出すのは、エラーの名前だけにする
    try {
      if ((await copyHandsToStash(this.env, userId, hands)) === "conflict") {
        return { result: "conflict" };
      }
    } catch (error) {
      console.error("handover failed", error instanceof Error ? error.name : "unknown");
      return { result: "failed" };
    }
    const result = this.ctx.storage.transactionSync((): ClaimGuestResult => {
      const taken = this.db
        .select({ id: schema.member.id })
        .from(schema.member)
        .where(eq(schema.member.userId, userId))
        .get();
      if (taken) {
        return { result: "alreadyMember" };
      }
      const updated = this.db
        .update(schema.member)
        .set({ userId, guestTokenDigest: null })
        .where(
          and(
            eq(schema.member.id, member.id),
            isNotNull(schema.member.guestTokenDigest),
            eq(schema.member.guestTokenDigest, member.guestTokenDigest ?? ""),
          ),
        )
        .returning({ id: schema.member.id })
        .all();
      return updated.length === 1
        ? { result: "claimed", count: hands.length }
        : { result: "notFound" };
    });
    if (result.result === "claimed") {
      // 失敗しても引き継ぎを成功にするのは、札は手札置き場に入っていて、閉じるときの記録が同じ書き込みをやり直すため
      await this.recordPotQuietly();
    }
    return result;
  }

  private handsOf(memberId: string) {
    return this.db
      .select({
        id: schema.hand.id,
        title: schema.hand.title,
        description: schema.hand.description,
        reason: schema.hand.reason,
      })
      .from(schema.hand)
      .where(eq(schema.hand.memberId, memberId))
      .orderBy(sql`rowid`)
      .all();
  }

  // 引かれた札の中身を、名前なしで集める。参加者の表は読まない（AI に札の主の名前を送らないため）
  private drawnCardsOf(roundId: string): SimmerCard[] {
    return this.db
      .select({
        title: schema.hand.title,
        description: schema.hand.description,
        reason: schema.hand.reason,
      })
      .from(schema.assignment)
      .innerJoin(schema.hand, eq(schema.hand.id, schema.assignment.drawnHandId))
      .where(eq(schema.assignment.roundId, roundId))
      .orderBy(schema.assignment.id)
      .all();
  }

  // 送る前に回数を数えて保存するのは、DO が再起動してアラームが再実行されても、1回の煮込みの上限を超えないため。
  // 上限に達していたら false を返し、呼び出さない
  private takeSimmerAttempt(roundId: string): boolean {
    return this.ctx.storage.transactionSync(() => {
      const round = this.db
        .select({ attempts: schema.round.simmerAttempts, status: schema.round.status })
        .from(schema.round)
        .where(eq(schema.round.id, roundId))
        .get();
      if (round?.status !== "simmering" || round.attempts >= maxSimmerAttempts) {
        return false;
      }
      this.db
        .update(schema.round)
        .set({ simmerAttempts: round.attempts + 1 })
        .where(eq(schema.round.id, roundId))
        .run();
      return true;
    });
  }

  // 一品の保存と実食への移行を同じ書き込みにするのは、一品があるのに実食にならない（またはその逆の）状態を残さないため
  private saveDishAndReveal(roundId: string, generated: GeneratedDish): void {
    const { dish } = generated;
    this.ctx.storage.transactionSync(() => {
      this.db
        .insert(schema.dish)
        .values({
          id: crypto.randomUUID(),
          roundId,
          title: dish.title,
          tagline: dish.tagline,
          concept: dish.concept,
          cardUsages: JSON.stringify(dish.card_usages),
          coreFeatures: JSON.stringify(dish.core_features),
          yamiPoint: dish.yami_point,
          contents: buildDishContents({
            concept: dish.concept,
            coreFeatures: dish.core_features,
            yamiPoint: dish.yami_point,
          }),
          promptVersion: generated.promptVersion,
          model: generated.model,
        })
        .onConflictDoNothing()
        .run();
      this.db
        .update(schema.round)
        .set({ status: "revealed" })
        .where(and(eq(schema.round.id, roundId), eq(schema.round.status, "simmering")))
        .run();
    });
  }

  private burn(roundId: string): void {
    this.db
      .update(schema.round)
      .set({ status: "burnt" })
      .where(and(eq(schema.round.id, roundId), eq(schema.round.status, "simmering")))
      .run();
  }

  // エラーのメッセージを出さないのは、札の文が入りうるため。
  // 生成の呼び出しの失敗にだけ状態と設定を足すのは、モデル名や effort の誤りを、OpenAI の障害と区別するため
  private logSimmerFailure(error: unknown): void {
    if (error instanceof SimmerFailure && error.kind === "request") {
      console.error("simmer failed", error.kind, {
        status: error.status,
        model: this.env.OPENAI_MODEL,
        effort: this.env.OPENAI_REASONING_EFFORT,
      });
      return;
    }
    console.error("simmer failed", error instanceof SimmerFailure ? error.kind : "unknown");
  }

  // 一品が Moderation に引っかかったときだけ、別のプロンプトで1回送り直す。引っかかった理由は、同じプロンプトでは変わらないため。
  // ほかの失敗を再試行しないのは、一時的な障害などで、再試行するかを奉行の判断（煮込み直し）にして、呼び出しを抑えるため。
  // 送り直しの前に試行を数えるので、DO が再起動してアラームが再実行されても、上限（maxSimmerAttempts）を超えない
  private async generateWithModerationRetry(
    roundId: string,
    seasoning: SeasoningId,
  ): Promise<GeneratedDish> {
    const cards = this.drawnCardsOf(roundId);
    try {
      return await generateDish(this.env, seasoning, cards);
    } catch (error) {
      if (
        !(error instanceof SimmerFailure) ||
        error.kind !== "flagged" ||
        !this.takeSimmerAttempt(roundId)
      ) {
        throw error;
      }
      this.logSimmerFailure(error);
      return regenerateDishSafely(this.env, seasoning, cards);
    }
  }

  // 失敗したら、その場で焦げにする。
  // 配信を最後にするのは、アラームを張り直せなくても、一品ができたことを全員の画面に届けるため
  private async runSimmer(): Promise<void> {
    let changed = false;
    try {
      const round = this.currentRound();
      if (round?.status !== "simmering" || round.seasoning === null) {
        return;
      }
      if (!this.takeSimmerAttempt(round.id)) {
        this.burn(round.id);
        changed = true;
        return;
      }
      try {
        const generated = await this.generateWithModerationRetry(round.id, round.seasoning);
        this.saveDishAndReveal(round.id, generated);
        changed = true;
      } catch (error) {
        this.logSimmerFailure(error);
        this.burn(round.id);
        changed = true;
      }
    } catch (error) {
      // ここへ来るのは、試行を数える前後の保存の失敗。待たずに張り直すと、アラームが続けて鳴り、削除の期限まで DO が起き続けるため
      this.logSimmerFailure(error);
      this.simmerNotBefore = Date.now() + simmerUnexpectedErrorDelayMs;
    } finally {
      try {
        await this.scheduleAlarm();
      } finally {
        if (changed) {
          this.broadcast();
        }
      }
    }
  }

  async alarm(): Promise<void> {
    const pot = this.db.select().from(schema.pot).get();
    if (!pot) {
      return;
    }
    const now = Date.now();
    // 結果の鍋を直接削除しないのは、閉じる前の処理（鍋の記録、ゲストの引き継ぎ）を通してから消すため
    if (pot.status === "finished") {
      await this.alarmFinished(pot, now);
      return;
    }
    // 期限の前に鳴ったときに張り直すのは、置けるアラームが1つで、このアラームを消費すると、期限の削除が二度と鳴らないため。
    // 離脱判定で鳴ったときも、ここを通り、削除の期限か次の離脱判定の期限に置き直す
    if (now < pot.deleteAt) {
      if (pot.status === "playing" && this.hasPendingSimmer()) {
        // 待ちの途中で鳴ったときに送らないのは、保存に失敗した直後に、アラームの再試行が、続けて鳴らないため
        if (now >= this.simmerNotBefore) {
          await this.runSimmer();
        } else {
          await this.scheduleAlarm();
        }
        return;
      }
      let changed = false;
      try {
        // finally で張り直すのは、引く処理が失敗しても、削除の期限のアラームを残すため
        try {
          const marked = this.markStaleMembersOffline(now);
          const drew = this.drawForAbsentMembers(now);
          const settled = this.settleSeasoningForAbsentMembers(now);
          changed = drew || marked || settled;
        } finally {
          await this.scheduleAlarm();
        }
      } finally {
        // 配信を最後にするのは、アラームの再試行では、引き済みで changed が false になり、配信が二度と出ないため
        if (changed) {
          this.broadcast();
        }
      }
      return;
    }
    await this.deleteEverything("expired");
  }

  // 閉じる期限が来たか、全員が離れたときに閉じる。
  // 失敗したら削除せず、あとで試し直す。ただし、結果から closeGiveUpAfterMs たつと諦める（失敗し続ける鍋が、DO に残り続けないため）
  private async alarmFinished(pot: typeof schema.pot.$inferSelect, now: number): Promise<void> {
    this.markStaleMembersOffline(now);
    const members = this.db
      .select({ id: schema.member.id, offlineSince: schema.member.offlineSince })
      .from(schema.member)
      .all();
    const everyoneLeft =
      members.length > 0 &&
      members.every(
        ({ id, offlineSince }) =>
          offlineSince !== null &&
          offlineSince + closeAfterAllLeftMs <= now &&
          !this.hasLiveSocket(id),
      );
    // 待ちの途中で鳴ったときに閉じないのは、失敗した直後に、ほかの経路のアラームが、再試行の間隔を縮めないため
    if ((now < pot.deleteAt && !everyoneLeft) || now < this.closeNotBefore) {
      await this.scheduleAlarm();
      return;
    }
    // 引き継ぎの最中に閉じないのは、D1 に札を書いたあとで鍋が削除され、引き継ぎが失敗に見えるため
    if (this.claimsInFlight.size > 0) {
      await this.ctx.storage.setAlarm(Date.now() + claimInFlightRetryDelayMs);
      return;
    }
    try {
      await this.closePot();
    } catch (error) {
      console.error("close failed", error instanceof Error ? error.name : "unknown");
      // 結果になった時刻は、削除の期限（結果の1時間後）から求める。列を足さずに済むため
      if (Date.now() >= pot.deleteAt - finishedTimeoutMs + closeGiveUpAfterMs) {
        console.error("close gave up");
        await this.deleteEverything("expired");
        return;
      }
      this.closeNotBefore = Date.now() + closeRetryDelayMs;
      await this.ctx.storage.setAlarm(this.closeNotBefore);
    }
  }

  // 接続を閉じるのを削除のあとにするのは、deleteAll が失敗したとき、閉じたと知らされた画面だけが、残った鍋を見失わないため。
  // 閉じたときだけ closed を送るのは、画面が、つなぎ直して「削除された」と見せずに、閉じたことを伝えるため
  private async deleteEverything(reason: "closed" | "expired"): Promise<void> {
    const sockets = this.ctx.getWebSockets();
    await this.ctx.storage.deleteAll();
    // 作り直すのは、deleteAll でテーブルも消え、動き続けるこの DO への呼び出しが「テーブルがない」で失敗するため。
    // 空の表が残るのは、起動時の migrate（コンストラクター）を、読む側で表の有無を見る作りに変えるより、鍋の起動を1か所に保つほうを選んだため。
    // blockConcurrencyWhile で包むのは、migrate が同期で終わる前提に頼らず、作り直しの間に他の呼び出しを入れないため
    await this.ctx.blockConcurrencyWhile(() => migrate(this.db, migrations));
    const closed = JSON.stringify({ type: "closed" } satisfies PotServerMessage);
    for (const ws of sockets) {
      if (reason === "closed") {
        try {
          ws.send(closed);
        } catch {}
      }
      this.closeQuietly(ws, 1001, "pot deleted");
    }
  }
}
