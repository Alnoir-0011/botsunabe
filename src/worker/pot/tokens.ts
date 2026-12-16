const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

// Math.random を使わないのは、予測できる乱数だと、招待トークンやゲストトークンを当てられるため
const randomToken = (byteLength: number) =>
  toBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));

export const createInviteToken = () => randomToken(16);

export const createGuestToken = () => randomToken(32);

export async function digestGuestToken(token: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
  );
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
