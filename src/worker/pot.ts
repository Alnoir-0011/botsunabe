import { DurableObject } from "cloudflare:workers";
import { count, eq, max } from "drizzle-orm";
import { type DrizzleSqliteDODatabase, drizzle } from "drizzle-orm/durable-sqlite";
import { migrate } from "drizzle-orm/durable-sqlite/migrator";
import {
  type InviteStatus,
  type InviteView,
  type PotSettings,
  type PotView,
  waitingTimeoutMinutes,
} from "../shared/pot-settings.ts";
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

export class Pot extends DurableObject<Env> {
  private readonly db: DrizzleSqliteDODatabase<typeof schema>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db = drizzle(ctx.storage, { schema });
    ctx.blockConcurrencyWhile(() => migrate(this.db, migrations));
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

  // ユーザー ID を先に見るのは、ログイン中の人が、同じ端末に残った別の人のゲストの Cookie の行に一致しないようにするため
  private async findMember(credential: PotCredential) {
    if (credential.userId !== undefined) {
      const byUser = this.db
        .select()
        .from(schema.member)
        .where(eq(schema.member.userId, credential.userId))
        .get();
      if (byUser) {
        return byUser;
      }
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

  async getView(credential: PotCredential): Promise<PotView | null> {
    const member = await this.findMember(credential);
    const pot = this.db.select().from(schema.pot).get();
    if (!member || !pot) {
      return null;
    }
    if (member.isHost) {
      return {
        role: "host",
        inviteToken: pot.inviteToken,
        capacity: pot.capacity,
        rounds: pot.rounds,
        handSize: pot.handSize,
        drawnCards: pot.drawnCards,
      };
    }
    return {
      role: "member",
      nickname: member.nickname,
      hostName: this.hostName(),
      capacity: pot.capacity,
      memberCount: this.memberCount(),
    };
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
    return this.ctx.storage.transactionSync((): JoinResult => {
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
  }

  async alarm(): Promise<void> {
    if (this.db.select().from(schema.pot).get()?.status !== "waiting") {
      return;
    }
    await this.ctx.storage.deleteAll();
    // 作り直すのは、deleteAll でテーブルも消え、動き続けるこの DO への呼び出しが「テーブルがない」で失敗するため。
    // 空の表が残るのは、起動時の migrate（コンストラクター）を、読む側で表の有無を見る作りに変えるより、鍋の起動を1か所に保つほうを選んだため。
    // blockConcurrencyWhile で包むのは、migrate が同期で終わる前提に頼らず、作り直しの間に他の呼び出しを入れないため
    await this.ctx.blockConcurrencyWhile(() => migrate(this.db, migrations));
  }
}
