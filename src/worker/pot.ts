import { DurableObject } from "cloudflare:workers";
import { count, eq, max } from "drizzle-orm";
import { type DrizzleSqliteDODatabase, drizzle } from "drizzle-orm/durable-sqlite";
import { migrate } from "drizzle-orm/durable-sqlite/migrator";
import { type PotServerMessage, pingMessage, pongMessage } from "../shared/pot-messages.ts";
import {
  type InviteStatus,
  type InviteView,
  type PotSettings,
  waitingTimeoutMinutes,
} from "../shared/pot-settings.ts";
import type { PotView } from "../shared/pot-view.ts";
import { parseClientMessage } from "./pot/messages.ts";
import migrations from "./pot/migrations/migrations.js";
import * as schema from "./pot/schema.ts";
import { digestGuestToken, sameToken } from "./pot/tokens.ts";

// 開始されない鍋を放置しないための期限。参加や操作では延ばさない
export const waitingTimeoutMs = waitingTimeoutMinutes * 60 * 1000;

export type PotParticipant =
  | { kind: "user"; userId: string; nickname: string }
  | { kind: "guest"; guestTokenDigest: string; nickname: string };

export type JoinResult = "joined" | "alreadyMember" | "full" | "started" | "notFound";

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
    const alreadyOpened = this.ctx.storage.transactionSync(() => {
      // 開き済みの鍋を断るのは、招待トークンが衝突したときに、他人の鍋を上書きしないため
      if (this.db.select().from(schema.pot).get()) {
        return true;
      }
      this.db
        .insert(schema.pot)
        .values({ id: 1, inviteToken: input.inviteToken, ...input.settings })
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
    await this.ctx.storage.setAlarm(Date.now() + waitingTimeoutMs);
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
      .map(({ id, ...member }) => ({ ...member, isMe: id === viewer.id }));
    const common = { capacity: pot.capacity, handSize: pot.handSize, members };
    if (viewer.isHost) {
      return {
        role: "host",
        inviteToken: pot.inviteToken,
        rounds: pot.rounds,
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
    if (this.db.select().from(schema.pot).get()?.status !== "waiting") {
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
