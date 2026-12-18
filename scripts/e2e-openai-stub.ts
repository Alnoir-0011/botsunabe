// E2E が OpenAI の代わりに応答するスタブ（test/e2e/support/openai-stub.ts）の置き場所。
// cloudflare.config.ts（Worker の接続先）と playwright.config.ts（スタブの起動）が同じ値を読む
export const E2E_OPENAI_STUB_PORT = 5175;
export const E2E_OPENAI_BASE_URL = `http://127.0.0.1:${E2E_OPENAI_STUB_PORT}/v1`;
