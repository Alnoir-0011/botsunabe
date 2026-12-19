// リクエストの URL を根拠にしないのは、本番が http のまま応答する（workers.dev で http が 200 になる）ため。
// リクエストの URL だと、http で開いた人の Cookie に Secure が付かず、トークンが平文で流れる。
// 公開するオリジン（BETTER_AUTH_URL）を根拠にすれば、本番は常に Secure で、http で開いた人の Cookie はブラウザが受け取らない
export function isSecureBaseUrl(baseUrl: string): boolean {
  return new URL(baseUrl).protocol === "https:";
}
