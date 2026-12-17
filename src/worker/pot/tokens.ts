import { env } from "cloudflare:workers";
import { inviteTokenPattern } from "../../shared/pot-settings.ts";

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

// Math.random を使わないのは、予測できる乱数だと、招待トークンやゲストトークンを当てられるため
const randomToken = (byteLength: number) =>
  toBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));

const inviteRandomLength = 22;

const encoder = new TextEncoder();

// 署名を付けるのは、でたらめな招待トークンで DO を作らせないため。DO は名前を渡すだけで作られ、30分のアラームも張られないので、
// 偽のトークンを Worker で断つしかない。専用のシークレットにしないのは、設定する値を増やさないため。
// 固定の接頭辞を付けるのは、同じシークレットを使う別の署名と混ざらないようにするため。
// 署名を8バイトに切るのは、トークンを URL に置ける長さに収めるため。1 IP あたり毎分60回の試行では、当てられない
async function signInviteToken(random: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.BETTER_AUTH_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`invite-token:${random}`));
  return toBase64Url(new Uint8Array(signature).slice(0, 8));
}

// 長さが違うと timingSafeEqual が例外を投げるので、先に長さを見る
export function sameToken(actual: string, expected: string): boolean {
  const a = encoder.encode(actual);
  const b = encoder.encode(expected);
  return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}

export async function createInviteToken(): Promise<string> {
  const random = randomToken(16);
  return random + (await signInviteToken(random));
}

export async function isSignedInviteToken(token: string): Promise<boolean> {
  if (!inviteTokenPattern.test(token)) {
    return false;
  }
  const random = token.slice(0, inviteRandomLength);
  return sameToken(token.slice(inviteRandomLength), await signInviteToken(random));
}

export const createGuestToken = () => randomToken(32);

// 32バイトの乱数の base64url。Cookie の値は利用者が決められるので、ヘッダーに載せる前に形を見る
export const guestTokenPattern = /^[\w-]{43}$/;

export async function digestGuestToken(token: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
  );
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
