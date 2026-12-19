// 末尾の / やパスを許さないのは、og:image の URL を「<オリジン>/og-image.png」で組み立てるため
export function parseSiteUrl(value: string | undefined): string {
  if (!value) {
    throw new Error(
      "VITE_SITE_URL が未設定です。本番のオリジン（例: https://example.com）を設定します",
    );
  }
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || url.origin !== value) {
    throw new Error(
      `VITE_SITE_URL はオリジンだけで指定します（例: https://example.com）: ${value}`,
    );
  }
  // http を localhost だけに許すのは、本番の共有プレビューが https でないと、画像が表示されないため
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(isLocal && url.protocol === "http:")) {
    throw new Error(`VITE_SITE_URL は https にします: ${value}`);
  }
  return url.origin;
}
