# CLAUDE.md（test/）

ルートの `CLAUDE.md` から、テストの章を移したものです。章の場所は、ルートの「実装メモの場所」にあります。

## テスト方針

| 層 | ツール | 置き場所 | 対象 |
| --- | --- | --- | --- |
| Worker・Durable Object・D1 | Vitest + `@cloudflare/vitest-plugin` | `test/unit/worker/**/*.test.ts` | API、鍋の進行、WebSocket のメッセージ、D1 への読み書き。本番と同じ workerd の中で動く |
| 画面 | Vitest + React Testing Library（jsdom） | `test/unit/client/**/*.test.{ts,tsx}` | コンポーネントの表示と操作 |
| E2E | Playwright（Chromium） | `test/e2e/*.spec.ts` | 複数の参加者で鍋を遊ぶ流れ。今はローカルだけで実行する |
| E2E（preview） | Playwright（Chromium） | `test/e2e-preview/*.spec.ts` | build しないと確かめられないこと（`_headers`、CSP） |

- `test/unit/shared/` は、Worker のプロジェクト（workerd）で実行します
- テストは実装と分けて `test/` に置きます。`test/unit/worker/` と `test/unit/client/` は、`src/worker/` と `src/client/` と同じ階層とファイル名にします（例: `src/worker/auth/auth.ts` のテストは `test/unit/worker/auth/auth.test.ts`）。特定のファイルではなく紐付けや設定を確かめるテストは、確かめる対象を名前にします（例: `d1-binding.test.ts`）
- テストからは、`src/` を `@/`、`test/support/` を `@test/` で読み込みます。定義は `tsconfig.base.json` の `paths` と `vitest.config.ts` の `resolve.alias` の2か所にあるので、変えるときは両方を直します
- `src/` のコードでは、このエイリアスを使いません。`vite.config.ts` に定義していないので、開発サーバーで読み込みに失敗します（`typecheck` と build は通るため、気づきにくい）
- `vitest.config.ts` の `include` に当たらないテストは、黙って実行されません。`src/shared/` のテストなど、新しい場所にテストを置くときは、どのプロジェクトで実行するかを決めて `include` に足し、テストの件数が増えたことを確かめます
- テスト用の型（`cloudflare:test`、`TEST_MIGRATIONS`）は `tsconfig.worker-test.json` でだけ有効です。本番の Worker のコードで使うと `typecheck` が失敗します
- 秘匿性のルール（下の章）は、Worker のテストで確かめます。WebSocket で各参加者に届いたメッセージに、手札の中身や未公開の割り当てが含まれないことを検証します
- Worker のテストから外部への通信（OpenAI など）は、MSW（`@msw/cloudflare`）で差し替えます。`test/support/worker/network.ts` の `network.use()` でハンドラーを登録します。鍋の Durable Object の中から呼んだ通信も差し替えられます（`test/unit/worker/outbound-mock.test.ts` で確かめています）
- 差し替えていない外部への通信は、本物の外部へ届かずに `500` で終わり、そのテストは失敗します（`test/support/worker/network.ts` の `onUnhandledFrame` と `test/support/worker/mock-network.ts`）。テストの終了後に起きた通信も止めます。本物の OpenAI をテストから呼ばないためです
- OpenAI に送ったリクエストの本文は、MSW のハンドラーで取り出して検証できます。札の主の名前を送っていないこと、札の文を `<cards>` タグで囲んでいることは、この方法で確かめます
- Worker のテストでログインした状態を作るときは、`test/support/worker/sign-in.ts` を使います（GitHub と Google の応答は MSW で差し替えます）
- ユーザーメニュー（Base UI の Menu）は、`test/support/client/userMenu.ts` の `openUserMenu()`、`chooseMenuItem()`、`logOut()` で操作します。メニューが開いている間は、Base UI の既定（モーダル）で、外側が `aria-hidden` になり、`role="alert"` などを探せなくなるため、探す前に `closeUserMenu()` で閉じます。`@testing-library/user-event` は入れていないので、`fireEvent.click` で開きます
- 画面のテストでは、`authClient` を `test/support/client/authClient.ts` の偽物に差し替えています（`test/support/client/setup.ts`）。ログイン中の表示は `logInAs()` で作ります。`getSession()` も、同じ状態を返す偽物です。失敗は `failGetSession()`（`error` が返る）と `rejectGetSession()`（例外）で作ります。保護対象の画面は、未ログインでは `/login` へ移るので、テストでは先に `logInAs()` を呼びます
- トーストの確認は、`test/support/client/toast.ts` の `toastRegion()` と `findToast()` を使います。`Toaster` は `cleanup()` でアンマウントされ、購読者のいない `toastManager` は何も保持しないため、テストの終了時にトーストを消す処理は要りません。`Toast.Close` は `aria-hidden` のことがあるため、フォーカスする前は、ロールではなく文字（「閉じる」）で探します
- E2E では、`page.evaluate` に関数ではなく式の文字列を渡します（`locator.evaluate` に文字列の関数を渡すと `undefined` が返ります）。E2E は GitHub と Google の本物のログインを通せないので、ログイン成功のトーストは、ユニットテストで確かめます（E2E は、未ログインで `login=success` を開いても出ないことまで）。ログイン中の画面を E2E で確かめるときは、`page.route` で `/api/auth/get-session` を差し替えます（`test/e2e/support/stubSession.ts`）。ログインが要る画面（`/cards` など）は、未ログインでは `/login` になるので、トーストの E2E は `/login?error=…` のように、ログインが要らない経路を開きます
- Markdown は Biome の対象外です（`docs/` は Claude Docs の写しのため）
