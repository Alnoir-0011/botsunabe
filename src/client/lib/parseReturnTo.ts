const FALLBACK = "/";
const baseOrigin = "https://return-to.invalid";

// better-auth の callbackURL の検査が拒否する文字（C0・C1 の制御文字）をそろえる。
// 正規表現にしないのは、Biome が制御文字を含む正規表現を禁じているため
function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

function extractPathname(value: string): string {
  const end = value.search(/[?#]/);
  return end === -1 ? value : value.slice(0, end);
}

function isLoginPath(pathname: string): boolean {
  return pathname === "/login" || pathname === "/login/";
}

function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

// `.` と `..`、エンコードされた `%2e` を解決した結果と、書かれたとおりのパスがずれる値は捨てる。
// 書かれたままの文字列で `/api` を判定すると、ブラウザとルーターが解決したあとの `/api` を見逃すため
function resolvesToSamePathname(value: string, pathname: string): boolean {
  try {
    const url = new URL(value, baseOrigin);
    return url.origin === baseOrigin && url.pathname === pathname;
  } catch {
    return false;
  }
}

export function parseReturnTo(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    return FALLBACK;
  }
  if (value.includes("\\") || hasControlCharacter(value)) {
    return FALLBACK;
  }

  const pathname = extractPathname(value);
  // %2F と %5C を捨てるのは、better-auth が callbackURL のパス部分にあると 403 にするため
  if (/%2f|%5c/i.test(pathname) || !resolvesToSamePathname(value, pathname)) {
    return FALLBACK;
  }

  // 小文字にそろえるのは、ルーターの経路の一致が大文字小文字を区別しないため
  const lowerCasePathname = pathname.toLowerCase();
  if (isLoginPath(lowerCasePathname) || isApiPath(lowerCasePathname)) {
    return FALLBACK;
  }

  return value;
}
