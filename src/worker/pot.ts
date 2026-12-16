import { DurableObject } from "cloudflare:workers";
import { and, eq, or } from "drizzle-orm";
import { type DrizzleSqliteDODatabase, drizzle } from "drizzle-orm/durable-sqlite";
import { migrate } from "drizzle-orm/durable-sqlite/migrator";
import { type HostView, type PotSettings, waitingTimeoutMinutes } from "../shared/pot-settings.ts";
import migrations from "./pot/migrations/migrations.js";
import * as schema from "./pot/schema.ts";
import { digestGuestToken } from "./pot/tokens.ts";

// 開始されない鍋を放置しないための期限。参加や操作では延ばさない
export const waitingTimeoutMs = waitingTimeoutMinutes * 60 * 1000;

export type PotHost =
  | { kind: "user"; userId: string; nickname: string }
  | { kind: "guest"; guestTokenDigest: string; nickname: string };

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
    host: PotHost;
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

  async getHostView(credential: PotCredential): Promise<HostView | null> {
    const guestTokenDigest =
      credential.guestToken === undefined
        ? undefined
        : await digestGuestToken(credential.guestToken);
    const matches = [
      credential.userId === undefined ? undefined : eq(schema.member.userId, credential.userId),
      guestTokenDigest === undefined
        ? undefined
        : eq(schema.member.guestTokenDigest, guestTokenDigest),
    ].filter((condition) => condition !== undefined);
    if (matches.length === 0) {
      return null;
    }
    const host = this.db
      .select()
      .from(schema.member)
      .where(and(eq(schema.member.isHost, true), or(...matches)))
      .get();
    const pot = this.db.select().from(schema.pot).get();
    if (!host || !pot) {
      return null;
    }
    return {
      inviteToken: pot.inviteToken,
      capacity: pot.capacity,
      rounds: pot.rounds,
      handSize: pot.handSize,
      drawnCards: pot.drawnCards,
    };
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
