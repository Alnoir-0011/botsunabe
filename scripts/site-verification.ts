// 英数字と - _ だけにするのは、確認コードを meta の属性にそのまま入れるため（HTML のエスケープを要らなくして、属性を壊す値を通さない）。
// 空を許すのは、Search Console を使わない公開もあるため。エラーに値を含めないのは、打ち間違いのコードをログに残さないため
export function parseSiteVerification(value: string | undefined): string {
  if (!value) {
    return "";
  }
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(value)) {
    throw new Error(
      "VITE_GOOGLE_SITE_VERIFICATION が Search Console の確認コードの形ではありません",
    );
  }
  return value;
}
