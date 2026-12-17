import { DurableObject } from "cloudflare:workers";
import { and, count, desc, eq, max, sql } from "drizzle-orm";
import { type DrizzleSqliteDODatabase, drizzle } from "drizzle-orm/durable-sqlite";
import { migrate } from "drizzle-orm/durable-sqlite/migrator";
import type { CardInput } from "../shared/card.ts";
import type { HandCardView } from "../shared/pot-hand.ts";
import { type PotServerMessage, pingMessage, pongMessage } from "../shared/pot-messages.ts";
import { isReadyToStart } from "../shared/pot-ready.ts";
import {
  type InviteStatus,
  type InviteView,
  type PotSettings,
  waitingTimeoutMinutes,
} from "../shared/pot-settings.ts";
import type { PotProgress, PotView } from "../shared/pot-view.ts";
import { pickDerangement } from "./pot/derangement.ts";
import { parseClientMessage } from "./pot/messages.ts";
import migrations from "./pot/migrations/migrations.js";
import { randomInt } from "./pot/random.ts";
import * as schema from "./pot/schema.ts";
import { digestGuestToken, sameToken } from "./pot/tokens.ts";

// 開始されない鍋を放置しないための期限。参加や操作では延ばさない
export const waitingTimeoutMs = waitingTimeoutMinutes * 60 * 1000;

// 鍋を閉じる処理（#16）ができるまでの暫定の上限。ゲストの Cookie（24時間）が切れると、その鍋に戻れる人がいなくなるため、それに合わせる。
// 開始しただけで消えない鍋を、未ログインで増やせると、DO と全員の札の中身が残り続けるため
export const playingTimeoutMs = 24 * 60 * 60 * 1000;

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

export type StartResult = "started" | "notFound" | "forbidden" | "notReady" | "alreadyStarted";

export type PotCredential = { userId?: string; guestToken?: string };

// DO へは Worker だけが届くので、利用者が付けたヘッダーは通らない。Worker は、確かめた値だけで要求を作り直して渡す
export const potUserIdHeader = "x-pot-user-id";
export const potGuestTokenHeader = "x-pot-guest-token";

type Member = typeof schema.member.$inferSelect;

// メモリに状態を持たず、休止から戻っても、印だけで SQLite から組み立て直せるようにする
type Attachment = { memberId: string; connectedAt: number; lastRefreshAt?: number };

// 上限で新しい接続を断らないのは、回線が切れたまま閉じた通知が来ない古い接続が、サーバー側に残る間、つなぎ直す人が締め出されるため
const maxSocketsPerMember = 8;

// refresh を捨てるのは、つないだあとの高頻度の送信が、DO の稼働時間とクエリを増やし続けるため
const minRefreshIntervalMs = 2000;

export class Pot extends DurableObject<Env> {
  private readonly db: DrizzleSqliteDODatabase<typeof schema>;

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
    return this.db
      .select()
      .from(schema.member)
      .where(eq(schema.member.guestTokenDigest, await digestGuestToken(credential.guestToken)))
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

  // 割り当てを読まないのは、実食まで誰にも返さないため。ここで返すのは、ラウンドの番号だけ
  private progressOf(pot: typeof schema.pot.$inferSelect): PotProgress {
    switch (pot.status) {
      case "waiting":
        return { stage: "waiting", round: null };
      case "playing":
      case "finished": {
        const current = this.db
          .select({ number: schema.round.number })
          .from(schema.round)
          .orderBy(desc(schema.round.number))
          .get();
        if (!current) {
          throw new Error("開始した鍋にラウンドがありません");
        }
        return { stage: "draw", round: current };
      }
      default: {
        // 進行状態を足したときに、ここで型の検査が失敗して、ビューへの対応付けを忘れないようにする
        const unknownStatus: never = pot.status;
        throw new Error(`知らない進行状態です: ${unknownStatus}`);
      }
    }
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
      ...this.progressOf(pot),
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
      this.createFirstRound();
      return "started";
    });
    if (result === "started") {
      // finally で配信するのは、setAlarm が失敗しても、開始を確定した鍋の状態を全員に届けるため。
      // アラームが置けなくても、削除の期限は deleteAt に確定しているので、古い30分のアラームが鳴っても、alarm() が期限まで張り直す
      try {
        // 書き込みの直後に、await を挟まず呼ぶ理由は、open() と同じ
        await this.ctx.storage.setAlarm(deleteAt);
      } finally {
        this.broadcast();
      }
    }
    return result;
  }

  // 開始と同じ transactionSync の中で呼ぶのは、playing なのにラウンドと割り当てがない状態を残さないため。
  // ラウンド1だけにするのは、前のラウンドが終わった状態（実食、F-10）がまだ作れず、2ラウンド目の作り方を書いても確かめられないため
  private createFirstRound() {
    const members = this.db
      .select({ id: schema.member.id })
      .from(schema.member)
      .orderBy(schema.member.seat)
      .all();
    const draweeIndexes = pickDerangement(members.length, randomInt);
    const roundId = crypto.randomUUID();
    this.db.insert(schema.round).values({ id: roundId, number: 1 }).run();
    members.forEach((drawer, index) => {
      const draweeIndex = draweeIndexes[index];
      const drawee = draweeIndex === undefined ? undefined : members[draweeIndex];
      if (!drawee) {
        throw new Error("assignment out of range");
      }
      this.db
        .insert(schema.assignment)
        .values({
          id: crypto.randomUUID(),
          roundId,
          drawerId: drawer.id,
          draweeId: drawee.id,
        })
        .run();
    });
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
    const { 0: client, 1: server } = new WebSocketPair();
    // accept() でなく acceptWebSocket() にするのは、接続を持ったまま DO を休止させるため
    this.ctx.acceptWebSocket(server, [member.id]);
    server.serializeAttachment({
      memberId: member.id,
      connectedAt: Date.now(),
    } satisfies Attachment);
    this.sendState(server);
    return new Response(null, { status: 101, webSocket: client });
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

  async alarm(): Promise<void> {
    const pot = this.db.select().from(schema.pot).get();
    // finished を消さないのは、閉じる処理（#16）が、鍋の記録を D1 に書き写してから削除するため
    if (!pot || pot.status === "finished") {
      return;
    }
    // 期限の前に鳴ったときに張り直すのは、置けるアラームが1つで、このアラームを消費すると、期限の削除が二度と鳴らないため
    if (Date.now() < pot.deleteAt) {
      await this.ctx.storage.setAlarm(pot.deleteAt);
      return;
    }
    // 先に閉じるのは、削除のあとに残る接続が、空の表を相手に待ち続けないため
    for (const ws of this.ctx.getWebSockets()) {
      ws.close(1001, "pot deleted");
    }
    await this.ctx.storage.deleteAll();
    // 作り直すのは、deleteAll でテーブルも消え、動き続けるこの DO への呼び出しが「テーブルがない」で失敗するため。
    // 空の表が残るのは、起動時の migrate（コンストラクター）を、読む側で表の有無を見る作りに変えるより、鍋の起動を1か所に保つほうを選んだため。
    // blockConcurrencyWhile で包むのは、migrate が同期で終わる前提に頼らず、作り直しの間に他の呼び出しを入れないため
    await this.ctx.blockConcurrencyWhile(() => migrate(this.db, migrations));
  }
}
