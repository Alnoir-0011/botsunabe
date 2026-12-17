# CLAUDE.md

## 概要

「没鍋（ぼつなべ）」は、2〜4人が没ネタの札を持ち寄り、互いの手札から裏向きのまま1枚ずつ引き合い、引かれた札を AI が1つのアプリ案に煮込む Web アプリです。引かれた札の中身は最後まで誰にも明かさず、プレイヤーが目にするのは煮込み上がった案（一品）だけです。

仕様は `docs/` にあります。実装の前に、該当する章を読んでください。

| ファイル | 内容 |
| --- | --- |
| [docs/requirements.md](docs/requirements.md) | 要件定義書の全文（ルール、機能 F-01〜F-19、AI 生成の仕様、画面、データモデル、非機能要件、技術構成） |
| [docs/screen-flow.md](docs/screen-flow.md) | 画面遷移図（S-01〜S-12） |
| [docs/er-diagram.md](docs/er-diagram.md) | ER 図（15種類のデータと保存先） |

`docs/` は Claude Docs の要件定義書の写しです。食い違ったら Claude Docs が正です。

## 用語とコード上の命名

コードの識別子は次の英語名にそろえます。UI の文言は日本語の用語を使います。

| 用語 | 英語名 | 意味 |
| --- | --- | --- |
| 札 | `card` | 没ネタ1件（タイトル、一言説明、没になった理由） |
| 手札置き場 | `stash` | ログインユーザーが札を貯めておく置き場 |
| 手札 | `handCard`（集合は `hand`） | 1つの鍋に持ち込んだ札。持ち込んだ時点の中身を写して持つ |
| 鍋 | `pot` | 1回のセッション |
| 奉行 | `host` | 鍋を開いたホスト。開始と進行を握る |
| 参加者 | `member` | 鍋に参加した人。ゲストも含む |
| ゲスト | `guest` | ログインせずニックネームだけで参加した人 |
| 出汁 | `dashi` | ラウンドごとに奉行が選ぶお題 |
| ラウンド | `round` | 割り当てから実食までの1周 |
| 割り当て | `assignment` | 誰の手札から引くかの組み合わせ |
| 引く | `draw` | 割り当てられた相手の手札から裏向きのまま1枚選ぶ |
| 煮込む | `simmer` | 引かれた札を AI に渡して1案にする |
| 一品 | `dish` | 煮込みで出来上がった案 |
| 実食 | `reveal` | 一品と割り当てを全員に公開する |
| 焦げ | `burnt` | AI の生成に失敗した状態 |
| 鍋の記録 | `potRecord` | 鍋が閉じたときに D1 に残す履歴 |

## 技術構成と制約

技術構成は確定しています。変える提案をするときは、先に理由を添えて確認を取ってください。

| 役割 | 使うもの |
| --- | --- |
| 画面 | React（Vite）の静的ファイルを Workers で配信 |
| API・ログイン | Cloudflare Workers（TypeScript） |
| 鍋の進行・リアルタイム | Durable Objects（鍋ごとに1つ。WebSocket の休止機能とアラームを使う） |
| 永続データ | D1（SQLite）。ユーザー、手札置き場の札、鍋の記録 |
| API のルーティング | Hono（`src/worker/app.ts`） |
| DB へのアクセス | Drizzle ORM。D1 と鍋の Durable Object の SQLite の両方で使う |
| ログイン | better-auth で GitHub・Google の OAuth を Workers 上に実装（外部の認証サービスは使わない） |
| 入力の検証 | Zod（Worker だけ。`/api/auth/update-user`、`/api/cards`、`/api/pots` の本文の形。画面と `src/shared/` では使わず、画面のバンドルには入れない） |
| AI | OpenAI API の小型モデルを、鍋の Durable Object から呼ぶ |

- Rails・Ruby、Next.js、Vercel、Supabase は使いません。常駐サーバーも持ちません
- 割り当て、札を引く順序、90秒の離脱判定、煮込みは、すべて鍋の Durable Object の中で行います。Workers やブラウザ側で進行を判断しません
- 割り当てと手札の並び順は、サーバー側で予測できない乱数（`crypto.getRandomValues` など）で決めます。`Math.random` は使いません
- 鍋の中のデータは Durable Object にだけ置きます。鍋が閉じるときに、履歴に必要な分（一品の記録、使われた札の記録など）だけを D1 に書き写し、鍋そのものは削除します
- D1 と Durable Object をまたぐ参照には外部キー制約がかかりません。整合性はアプリ側で保ちます
- 費用は既存の Workers Paid プラン（月額5ドル）の範囲に収めます。1つの鍋で呼べる生成の回数は「ラウンド数 + 焦げたラウンドごとに1回の煮込み直し」までです

### Cloudflare の設定とツール

Cloudflare の新しい CLI `cf` と `cloudflare.config.ts` を使います。Wrangler と `wrangler.jsonc` は使いません（Vite プラグイン v2 は `wrangler.jsonc` を読まず、v2 でビルドしたものは Wrangler ではデプロイできないため）。

- Worker の設定（バインディング、Durable Object、静的アセットの配信）は `cloudflare.config.ts` に書きます
- 自分の Worker の Durable Object は `env` ではなく `ctx.exports.Pot` から使います。テストでは `import { exports } from "cloudflare:workers"` の `exports.Pot` を使います
- `Env` の型は `cf workers types` が `.cloudflare/types/index.d.ts` に生成します。このファイルは Git に入れません。設定を変えたら `pnpm run typecheck` で作り直します
- `cf` は 2026-12 時点でオープンベータで、仕様が変わることがあります。設定の書き方は記憶に頼らず、`node_modules/cf` の型定義か公式ドキュメントで確かめます
- Cloudflare 上の D1 はまだ作っていません。`cloudflare.config.ts` の `bindings.d1()` の `id` は、`scripts/local-d1.ts` のローカル用の固定 UUID です。ローカルにマイグレーションを当てるスクリプト（`scripts/migrate-local-d1.ts`）も同じ値を読みます。D1 を作ったら `scripts/local-d1.ts` の値を本物の ID に置き換え、`pnpm run db:migrate:local` で当て直します（ローカルの DB も別のものになるため）。`deploy` スクリプトは、そのときに足します
- Worker が処理する経路は、OAuth のコールバックや WebSocket も含めて、すべて `/api/` の下に置きます。`cloudflare.config.ts` の `runWorkerFirst` が `/api/*` だけなので、それ以外の経路は静的アセットが先に応答し、SPA の `index.html` が返ります
- HTML のセキュリティヘッダー（CSP など）は Worker では付けられません（HTML は Worker を通らないため）。静的アセットの `public/_headers` で付けます
- `/api/` のレスポンスには、`src/worker/api-headers.ts` が `Cache-Control: no-store` と `X-Content-Type-Options: nosniff` を付けます（`_headers` は Worker のレスポンスにかからないため）
- API は受け付ける HTTP メソッドを限り、それ以外には `405` と `Allow` ヘッダーを返します（`/api/health` が見本です）。Hono は GET の経路に HEAD でも応答し、`Allow` にも HEAD を含めます
- API のエラーは `{ "error": "<HTTP の状態の名前>" }` の JSON で返します（`400`、`401`、`403`、`404`、`405`、`409`、`413`、`426`、`429`、`500`）。想定外のエラーは `src/worker/error-handler.ts` が中身を伏せた `500` にし、ログにはエラー名と、Drizzle のエラーならクエリだけを出します。エラーのメッセージには札の文などのパラメーターが入りうるため、ログにもレスポンスにも出しません

### ログイン

ログインは better-auth です。設定は `src/worker/auth/auth.ts` にあります。公式の使い方に沿い、better-auth にない動きは独自に実装しません。要件のために必要になったら、先に相談します。

- `/api/auth/*` は `auth.handler` にそのまま渡します。使わない経路は `disabledPaths` で閉じています。閉じる経路を列挙する方式なので、better-auth を上げるときは、経路が増えていないかと、`/update-user` の経路名と、`hooks.before` が返した本文の反映のされ方が変わっていないかを確かめます（`image` を拒否するテストが検出します）。パスにトークンを含む `/reset-password/:token` は閉じられません（パスワード認証は無効です）
- ログインが必要な API には、`src/worker/auth/require-user.ts` の `requireUser` を付け、ユーザーの ID を `c.get("userId")` で受け取ります。ここではセッションを延長しません
- セッションは D1 に置きます。期限は7日で、画面が `get-session` を呼ぶと延びます。使い続けられるセッションは期限が切れません。ほかの端末のログインを切る機能は作りません（#28）。セッショントークンは D1 にそのまま保存されます（Cookie は署名付き）
- ユーザーの統合は better-auth の既定のままです。後からログインする方式と登録済みのユーザーの両方でメールアドレスが確認済みで一致すれば、同じユーザーになります。確認済みのメールが再利用された場合（退職した会社のアドレスなど）に、別の人が同じユーザーに入れるリスクは受け入れています
- メールアドレスが未確認のログインでは、ユーザーを作りません（`databaseHooks.user.create.before`）。画面には、ほかの失敗と同じ「ログインできませんでした」が出ます
- GitHub と Google の API は呼ばないので、アクセストークン、更新用のトークン、ID トークンは保存しません（`databaseHooks.account` で `null` にします）。`encryptOAuthTokens` は、フックを通らない書き込みに備えて残しています
- 表示名は `/api/auth/update-user` で変えます。この経路は `image` も受け付けるので、`hooks.before` で本文を `name` だけに限ります（Zod の `strictObject`）。この検査はセッションの確認より先に動くので、巨大な入力は、1文字ずつ数える前に長さで断ります。better-auth のほかの項目を変えられるようにするときも、この検査を通します
- 表示名の制約（前後の空白を除いて1〜20コードポイント。改行、制御文字、見えない書式文字は不可。ただし、語や絵文字をつなぐ U+200C と U+200D は使える）は `src/shared/user-name.ts` にあり、Worker と画面の両方で使います。ユーザーを作るときは、ログイン先の名前を同じ制約に整えます（`databaseHooks.user.create.before`）。`/update-user` を通らない更新にも、`databaseHooks.user.update.before` で同じ整形をかけます。保存される表示名は常に制約内です
- 新規ユーザーは、`signIn.social` の `newUserCallbackURL` で `/settings?welcome=true&login=success` へ移します（`LoginButtons`。`login=success` は、ログイン成功のトーストを出す目印です。「画面」の章を参照）。戻り先（`returnTo`）が `/` でないときは、`returnTo=<エンコード済み>` も付け、設定画面の「ログインする前の画面に戻る」から戻れます（招待URLからのログインのため。`/settings` の `validateSearch` が `parseReturnTo` を通し、不正な値は省かずに `undefined` で返します。省くと、親の経路が通した検査前の値が残るためです）
- ログインはリダイレクト方式だけです。Google の ID トークンを直接送る方式（`disableIdTokenSignIn`）と、ログインの開始で `scopes` を指定する要求は拒否します
- IP アドレスは `cf-connecting-ip` から取ります
- **レート制限は、今は本番で効きません。** better-auth の既定は `NODE_ENV` が `production` のときだけ有効で、Worker では `NODE_ENV` を設定していないためです。方式は本番の準備（#20）で決めます
- CSRF 対策は2つです。`/api/auth/*` は better-auth のオリジン検査、API 全体は Hono の `csrf()` です。`csrf()` は `Content-Type` のないリクエストもフォーム送信とみなすので、テストから `POST` を送るときは `Origin` ヘッダーを付けます
- better-auth はテストの環境ではオリジン検査を省くため、`disableOriginCheck: false` を指定しています
- ログには、better-auth のメッセージのコロンより前と、引数のうちエラーの名前とクエリ（`toLogEntry`）だけを出します。コロンの後には送られた URL などが入るためです。`onAPIError` は `throw: true` で、想定外のエラーは Hono の `handleError` が処理します（better-auth に処理させると、クエリのパラメーターがログに出ます）
- `/api/auth/*` の想定内のエラーは、better-auth の形式で返ります
- `src/worker/db/auth-schema.ts` は better-auth の CLI が生成します。手で書き換えません。生成し直すときは、次を順に実行します（`auth@` の版は better-auth に合わせます）

```sh
BETTER_AUTH_TELEMETRY=0 pnpm dlx auth@1.7.30 generate --config src/worker/auth/auth.ts --adapter drizzle --dialect sqlite --output src/worker/db/auth-schema.ts --yes
pnpm run format
pnpm run db:generate
```

- 本番の準備（#20）では、次を行います
  - GitHub と Google の OAuth アプリを本番用に登録し、`BETTER_AUTH_URL` を本番のオリジンにする（`https` でないと Cookie に `Secure` が付きません）
  - 鍋を開く API（1 IP あたり60秒に10回）と鍋と招待の読み出し（60秒に60回）の回数制限（Workers Rate Limiting）の値を、実際の使われ方に合わせて見直す。同じ Wi-Fi の4人が別々の鍋を開いても足りる値にする。参加の回数制限（60秒に10回）も、同じ Wi-Fi の4人が続けて参加できる値かを見直す。Cloudflare 上のバインディングは、`cloudflare.config.ts` の `OPEN_POT_LIMITER`（名前空間 `1001`）、`READ_POT_LIMITER`（`1002`）、`JOIN_POT_LIMITER`（`1003`）、`WS_POT_LIMITER`（`1004`。待合の WebSocket の接続。60秒に30回）。WebSocket の接続は、同じ Wi-Fi の4人が再読み込みや再接続を繰り返しても足りる値かを見直す。Workers Rate Limiting はロケーションごとの近似値で、厳密な上限ではない。IP を変えられる相手（IPv6 の別の /64、プロキシ）には、IP ごとの数えでは防ぎきれない。未ログインで DO を作れる点も含めて、IP によらない上限（Turnstile、DO の総数の上限など）を要るかどうか決める
  - デプロイ後に、本番で次の2点を確かめる（どちらも本番でないと確かめられない）
    - `curl -I http://<本番のホスト>/` で、http が https へリダイレクトされるか。http のまま応答が返るなら、ゲストの Cookie（`pots.ts` の `secure`）がリクエスト URL の https だけを根拠にしているため、`Secure` が付かない恐れがある。その場合は `BETTER_AUTH_URL` を根拠にそろえる
    - `/api/pots` に `cf-connecting-ip` が付いて届くか。付かないと、全員が `unknown` の1つの枠を共有し、すぐ `429` になる（dev では、ヘッダーなしだと `unknown` に集まることを確かめた）
  - ログインのレート制限の方式を決める（Cloudflare 側で制限するか、better-auth の `rateLimit` を D1 に保存して有効にするか）。better-auth の既定は、ログインの開始が IP ごとに10秒で3回なので、同じ Wi-Fi の4人が同時にログインできる値にする
  - 利用規約に、ログインで保存する情報（メールアドレス、アイコン画像の URL、IP アドレス、User-Agent）を書く

### 画面

| 役割 | 使うもの |
| --- | --- |
| ルーター | TanStack Router（ファイルベース。`src/client/routes/`） |
| API の結果 | TanStack Query（`QueryClientProvider` は `src/client/App.tsx`） |
| ログイン状態 | better-auth の `authClient.useSession`（`src/client/lib/authClient.ts`）。TanStack Query には入れない |
| トースト | Base UI の Toast（`@base-ui/react/toast`）。`Toaster`（`AppLayout` に1つ）と `src/client/lib/toast.ts` |
| 鍋の状態 | サーバーがその人向けの全体を毎回送り、鍋の部屋の Context でそのまま置き換える。差分は送らない |
| スタイル | Tailwind CSS v4。色とフォントは `src/client/styles.css` の `@theme`。ダークの色は同じファイルの `@media (prefers-color-scheme: dark)` で上書きする（「配色」を参照） |
| フォント | Fontsource の Dela Gothic One（`font-display`）と Zen Kaku Gothic New（本文）を自前で配信する。ログインのボタンだけは Google Sans（`font-login`）。外部から読み込まない |

| 画面 | 経路 |
| --- | --- |
| トップ | `/`（未ログインでも開ける） |
| S-01 手札置き場 | `/cards` |
| S-02 没鍋を開く | `/pots/new` |
| S-03 参加 | `/join/$inviteToken` |
| S-04〜S-07 鍋の部屋 | `/pots/$potId`（`PotRoom` が段階で切り替える） |
| S-08 登録の案内 | `/pots/$potId/register` |
| S-09 履歴 | `/history` |
| S-10 鍋の記録 | `/history/$recordId` |
| S-11 設定 | `/settings` |
| S-12 ログイン | `/login` |

- `src/client/routes/` には経路の定義だけを置き、画面は `src/client/screens/` に置きます
- ログインが必要な画面（S-01、S-09、S-10、S-11）は、pathless layout 経路 `src/client/routes/_authed.tsx` の子です。経路の ID は `/_authed/settings` のように `_authed` が付くので、`getRouteApi` にはその ID を渡します。ログインが必要な画面を足すときは、`_authed.*.tsx` の名前で作ります
- `_authed` の `beforeLoad` は `fetchSession()`（`authClient.getSession()` の失敗を `SessionCheckError` にする）でログイン状態を確かめ、未ログインなら `/login?returnTo=<元の href>` へ `redirect` します。`returnTo` からは、ログインの結果の検索パラメーター（`login`、`error`、`error_description`）を除きます（`toReturnTo`）。残すと、次のログインで `login=success` が2つになり、成功のトーストが出ないためです。`useSession` ではなく `getSession()` なのは、`beforeLoad` が hook を呼べないためで、画面を移るたびに `/api/auth/get-session` の通信が1回増えます。`/pots/new`（ゲストが奉行になる）、`/join/$inviteToken`、`/pots/$potId` とその子（ゲストが入る）、`/login` は `_authed` の外です
- `getSession()` が失敗したとき（`error` が返る、通信の失敗で例外になる）は、未ログインとして移さず、`SessionCheckError` を投げます。`_authed` の `errorComponent` が、見出し「ログイン状態の確認」と、「ログイン状態を確認できませんでした。」「もう一度確認する」（`router.invalidate()`。`SessionCheckFailed`、`SessionGate` と共通）を出します。ほかのエラーは `ErrorScreen` です。有効なセッションでも、移動のときの通信が1回失敗すると、この表示になります。直前の結果を使い回さないのは、期限切れを見逃さないためで、この影響は受け入れています
- S-12（`/login`）は、GitHub と Google のログインボタン（`LoginButtons`）を置きます。ログイン済みで開くと、`returnTo`（なければ `/`）へ移ります。`getSession()` が失敗したときは移さず、ボタンを出します（ボタンが一番必要な画面のため）
- 戻り先 `returnTo` は、`/login` の `validateSearch` で `src/client/lib/parseReturnTo.ts` を通します。同じオリジンのパス（検索とハッシュを含む）だけを通し、`//`、`\`、外部の URL、制御文字（C0・C1）、パス部分の `%2F` と `%5C`、`/login` 自身、`/api` 以下は、黙って `/` にします。移動を繰り返さないためと、Worker の経路へ移らないためです。`.` や `..` で解決すると別のパスになる値（`/x/../api/…`）も `/` にします。大文字小文字は区別せずに `/login` と `/api` を判定します（ルーターの一致が区別しないため）。`\` や `%2F` を捨てるのは、better-auth の `callbackURL` の検査が `403` にし、そのリンクからログインできなくなるためです
- ログインの失敗の戻り先（`errorCallbackURL`）は `/login?returnTo=<エンコード済み>` です（`returnTo` が `/` のときは `/login`）。保護対象の画面を指すと、`/login` への移動で `?error=` が消え、失敗が伝わらないためです。better-auth が戻り先を決められないときの `onAPIError.errorURL` も `/login` です。失敗はこれまでどおり、トーストで伝えます
- 保護対象の画面を開いたまま、期限切れや別のタブでのログアウトで未ログインに変わったときは、`useResetCacheOnUserChange` が `router.invalidate()` を呼び、`beforeLoad` を動かし直して `/login?returnTo=<現在地>` へ移します。`beforeLoad` は移動のときにしか動かないためです。自分でログアウトしたとき（`UserMenu`）は、保護対象の画面にいれば、戻り先を付けずに `/login` へ移します。共用の端末で次にログインする人を、前の人が見ていた画面へ移さないためです。なお、`invalidate()` は `_authed` の外の経路の `beforeLoad` も動かし直しますが、鍋との接続は親の経路 `pots.$potId.tsx` のコンポーネント（`PotConnectionProvider`）が持ち、`beforeLoad` は `rejectUnsafeId` だけなので、`invalidate()` では張り直されません。ログイン状態の変化で張り直すのは、`PotConnectionProvider` が `useSession` のユーザー ID を見て行います（「鍋の待合（F-06）」の章）
- トップ（`/`、`RootScreen`）は `_authed` の外で、未ログインでも開けます。保護対象の画面（`/cards` など）を未ログインで開くと `/login` へ移ります。画面を移すだけではデータは守れません。データの保護は、サーバー側の `requireUser`（未ログインは `401`）で行います
- トップのログイン状態は `SessionGate` で取ります。確認中と確認失敗の表示は、画面下に固定したボタンのうち、ログイン状態で変わる分（札を見る、履歴を見る、ログイン、注記）だけを置き換え、見出し・遊び方・イラスト・「没鍋を開く」は出したままにします。「没鍋を開く」を `SessionGate` の外に置くのは、ログイン状態に関係なく同じリンクで、確認中や確認失敗でも押せるようにするためです（押した先の S-02 は未ログインでも開けるので、ログイン状態の確認を待つ必要がありません）。ボタンは、ログイン中が「没鍋を開く」「札を見る」（`/cards`）「履歴を見る」（`/history`）、未ログインが「没鍋を開く」「ログイン」と注記です。固定のボタンの入れ物は `FixedActionBar`（S-01 と共通）で、上端は、スクロール中の本文が急に切れて見えないよう、グラデーションでぼかします。未ログインで「没鍋を開く」を押すと、ログインを求めずに S-02 へ移ります（ゲストが奉行になります。「鍋を開く」の章を参照）。固定のボタンが遊び方を覆わないよう、本文の下に `h-44` の余白を取ります（E2E の `test/e2e/top.spec.ts` が、幅 360px で確かめます）
- 参考デザインの右上の「ぼつなべ」は出していません。ヘッダーは全画面共通の `AppLayout` のままです
- トップの見出し（h1）が `font-display`（Dela Gothic One）でなく、本文フォントの太字（700）なのは、参考デザインの見出しが、Dela Gothic One より細いゴシック体の太字のためです。参考デザインはもっと太く見えますが、Zen Kaku Gothic New は 400 と 700 だけを読み込んでいるので、ウェイトを足さずに 700 にしています
- `SessionGate` は、`useSession` の確認中と確認失敗の表示のために残しています（設定の `SettingsScreen` と、トップの `RootScreen`）。`beforeLoad` で確かめたあとでも、`useSession` の取得が終わるまでは、セッションの値がありません
- S-11 は、ヘッダーのユーザーメニュー（アバターと表示名を押すと開く）の「設定」から開きます。メニューには「設定」と「ログアウト」の2項目があります。アバターの頭文字は、表示名の先頭の書記素（`Intl.Segmenter`）です。コードポイントで切ると、ZWJ でつないだ絵文字や国旗が途中で切れるためです。選択中の項目は、背景を `card-action` で塗って文字を `card` 色にします（背景の薄い濃淡だけでは、キーボードで見分けられないため）。鍋の部屋から開くと部屋を離れ、鍋との接続は閉じます（親の経路がアンマウントされるため）。戻ると、つなぎ直して全体を受け取ります。離れている間の通知は受けません
- `src/client/routeTree.gen.ts` は自動生成で、Git に入れます。手で書き換えません。経路を足したり消したりしたら、`pnpm run dev` か `pnpm run build` で生成し直してから `typecheck` します
- S-08 を鍋の部屋の子の経路にしているのは、鍋が閉じる前に登録する必要があるためです。鍋との接続は、親の経路 `pots.$potId.tsx` で持ちます
- `PotRoom` は今、経路から `waiting` を受け取ります（段階は固定）。サーバーの鍋の状態の `status` との対応付けは、開始（F-07）を実装するときに決めます
- `/api/` の下への移動は、ルーターの `Link` ではなく `<a href>` を使います。ログインはリンクではなく `authClient.signIn.social`（`POST`）で始めます。ボタンは `LoginButtons` で、戻り先は `returnTo` に渡します
- 経路に ID を足したら、`beforeLoad` で `src/client/lib/rejectUnsafeId.ts` を呼びます。ルーターは `%2F` を `/` に戻して渡すため、そのまま API の URL に埋め込むと別の経路を呼べます。URL を組み立てるときは `encodeURIComponent` も通します
- 招待トークンは URL に残ります。参加できたら `replace` で鍋の部屋へ移り、履歴に `/join/...` を残しません（「招待・参加」の章）
- ログインの戻り先（`returnTo`）は、認可の開始時に D1 の `verification` に平文で保存されます。参加の画面（S-03）は `/join/<招待トークン>` を渡すので、招待トークンが D1 に一時的に残ります。開始されない鍋は30分で削除されるため、受け入れています
- ログインのボタンは、[Google のブランドガイドライン](https://developers.google.com/identity/branding-guidelines)の Light テーマに合わせています。「G」ロゴ（`public/google-g.png`）は公式素材から切り出したもので、色や形を変えません。ログイン中も表示します。GitHub のボタンは同じ見た目にして、[GitHub の公式素材](https://brand.github.com/foundations/logo)の黒いマーク（`public/github-mark.svg`）を、色も形も変えずに付けます（改変しないため、このファイルは Biome の対象から外しています）
- 検索パラメーターは、経路の `validateSearch` で型を決め、画面では `getRouteApi` で読みます。ログインの結果を伝える `?error=` と `?login=success` は、ルート（`__root.tsx`）の `validateSearch` で受け、`AppLayout` の hook（`useLoginResultToast`）が読んでトーストを出し、読んだらすぐ URL から消します（ほかのパラメーターは残します）。`error`、`error_description`、`login` は、1回の `navigate` でまとめて消します。別々に消すと、後の変更が先の変更を上書きして、片方が URL に残るためです。この `navigate` は `hash: true` で、URL の `#` 以降を保ちます（省くと、ルーターが `#` 以降を捨てます）。`error` と `error_description` は、ルート（`__root.tsx`）が全経路で受けて URL から消すので、ほかの経路の検索パラメーターに、同じ名前を使いません
- ログイン成功の目印 `login=success` は、`LoginButtons` が `callbackURL`（成功の戻り先）と `newUserCallbackURL` にだけ付けます（`errorCallbackURL` には付けません）。戻り先に `#` があるときは、目印を `#` の前に付けます。OAuth の移動でページが読み直され、メモリ上のトーストは消えるため、URL で渡します。`useLoginResultToast` は、セッションの確認が終わるまで待ち（確認に失敗している間も待ちます。未ログインと同じに扱うと、ログインできているのに目印を捨てるため。`SessionGate` が出す再試行で取得できたら、そのとき処理します）、ログイン中のときだけ「ログインしました。」を出します。未ログインなら、何も出さずに目印だけ捨てます（URL を手で組み立てても出ません）。`success` 以外の値は `validateSearch` で捨てます
- `?error=` は、better-auth が付ける `error_description` と一緒に URL から消します。ルーターは `?error=123`、`?error=true`、`?error=null` を数値、真偽値、null として読み、`?error={"a":1}` はオブジェクトとして読みます。`validateSearch` は、文字列のときだけその値を、文字列でなければ空文字を通し（`error_description` も同じ）、どの値でもログインの失敗として扱います。`String()` にしないのは、オブジェクトでは例外を投げて、画面全体が「エラーが起きました」になり、URL に残るので再読み込みしても直らないためです。ログイン中は、`?error=` が付いていてもトーストを出さず、URL からだけ消します（偽の URL でログインの失敗を見せないため）。未ログインで出したログイン失敗のトーストは、別のタブでのログインなどでログイン中になったら閉じます（ほかのトーストは閉じません）。`?error=` と `login=success` が同時にあるときは、失敗だけを出します
- 画面の描画に失敗すると「エラーが起きました」が出ます（`router.ts` の `defaultErrorComponent`）
- ログアウトでは `QueryClient` のキャッシュとトーストを消してから、「ログアウトしました。」を出します（`UserMenu`。前のユーザーの札やメッセージが残らないように）。ユーザーが変わった場合は、`useResetCacheOnUserChange`（`AppLayout`）が、データを取り直し、トーストを消します。別のユーザーに変わったときは全部、未ログインに変わったとき（ログアウトや期限切れ）は「ログアウトしました。」の成功のトースト以外を消し、`router.invalidate()` で `/login` への移動を動かします（`closeAllToastsExcept`）。以前は `UserMenu` が立てる合図の ref で「消さない」を伝えていましたが、ログアウトの直後に出た別のトーストが残るため、やめました。未ログインからログイン中への変化では、何も消しません。ログアウトの直後に、再ログインと期限切れが約6秒以内に続くと、前の「ログアウトしました。」が残ることがあります（自動で消えるため、受け入れています）。`closeAllToastsExcept` のために、`toast.ts` は出したトーストの id を集合として持ちます（Base UI の `toastManager` に、表示中の一覧を取る手段がないため）
- ログイン状態を一度も確認できないまま取得に失敗した場合は、未ログインとして扱わず、再試行を出します（`_authed` の `errorComponent` と `SessionGate`）
- 演出は、OS で動きを減らす設定の人には省略します。CSS は Tailwind の `motion-safe:` / `motion-reduce:`、JavaScript で動かすものは `src/client/lib/useReducedMotion.ts` を使います

#### 配色（ライトとダーク）

- 配色は、端末の設定（`prefers-color-scheme`）に従います。画面内に切り替えのボタンは置きません。ライトは従来の色（`surface` `#fdf8f0`、`ink` `#2b2320`）、ダークは S-01 の参考デザインの色（`surface` `#241b16`、`ink` `#f3ede4`）です
- 色は `@theme` のトークンで持ち、ダークでは `:root` の値を上書きします。画面と部品には、`bg-white` や `bg-ink/50` のような固定の色を書かず、トークンを使います。`bg-ink/50` を使わないのは、ダークで `ink` が明るい色になり、モーダルの背面が白く濁るためです（背面は `bg-black/50`）
- 札のカードと入力欄（`card`、`card-ink`、`card-muted`、`card-action`）は、ダークでも明るいクリーム色のままです。参考デザインが、暗い背景の上にクリーム色のカードを置いているためです。入力欄は、ダークでも文字色が暗い色になるよう、`bg-card text-card-ink` を付けます
- 主な操作の色は `accent`（オレンジ。`#e8763a`）で、ライトとダークで同じです。その上の文字は `accent-ink` です
- ログインのボタン（`LoginButtons`）は、ブランドガイドラインに合わせた固定の色で、ダークでも変えません
- 鍋のイラスト（`public/pot.svg`）は、S-01 の見出しの右に出します。色は固定で、画面は `alt=""` の装飾として出します
- トップの鍋のイラスト（`public/top-illustration.svg`）は、背景なしの素材を `bg-panel`（`#2c221b`）の角丸のパネルの中に出します。パネルの色は、ライトでもダークでも同じ固定色です（蒸気が明るい色で、ライトの背景色にすると鍋が見えなくなるため）。素材の `?` は、Dela Gothic One の字形をパスにしたものです（`<img>` で読む SVG は、自前で配信するフォントを使えないため）。生成元の記録（C2PA）のメタデータは外しています
- E2E で、ライトとダークの背景色（`test/e2e/layout.spec.ts`）と、幅 360px でヘッダーが1行であること（`test/e2e/toast.spec.ts`）を確かめています

#### トースト

画面の右上に出す短いメッセージです。表示場所は `AppLayout` の `Toaster` に1つだけ置き、`useToast()`（`src/client/lib/toast.ts`）の `success` / `info` / `error` で出します。

| 種類 | 読み上げ | 消えるとき |
| --- | --- | --- |
| `success`、`info` | `role="status"` 相当（polite） | 約6秒で自動で消える |
| `error` | `role="alert"` 相当（`priority: "high"`） | 閉じるまで消えない（`timeout: 0`） |

- いま出しているもの: 設定の「保存しました。」、ログイン成功、ログアウト成功、ログインの失敗（`?error=`、ログインを始められなかったとき）、ログアウトの失敗。`info` は用意しているだけで、まだ使っていません
- 文言は画面側の固定の日本語だけにします。サーバーのエラー本文や、`?error=` の値そのものは出しません（`src/client/lib/loginErrorMessage.ts`）
- トーストにしないものは、画面内に残します。入力欄に紐づく検証エラー、保存失敗、ログインが切れました、`?welcome=true` の案内文、`SessionGate` の確認中と確認失敗です。トーストは画面を移動しても残るため、その画面の入力や状態に紐づく内容は、トーストにしません
- 位置は `fixed` で、ヘッダー（約56px）の下（`top-14`）、右寄せ、幅は最大 `max-w-sm` です。狭い画面では左右に余白を残した幅になります。上端に付けないのは、狭い画面でヘッダーのユーザーメニューを覆うためです。ヘッダーは `flex-wrap` にせず1行に固定します（長い表示名は省略します）。2行に折り返すとヘッダーの高さが変わり、固定位置のトーストが重なるためです。幅 360px で、全角20文字の表示名でも重ならないことを、E2E で確かめています
- 同じ種類と文言のトーストは、1つにまとめます（`id` を種類と文言から作ります）。表示中に同じトーストを出し直すと、`toast.ts` が先に `close` してから `add` します。同じ `id` の `add` だけでは、Base UI が中身と消えるまでの時間だけを更新し、要素の作り直し、並び順、出現の演出、上限の再計算が行われないためです。同じ `id` は React の `key` も同じで、要素が使い回されるので、出すたびに変わる `data.shownCount` を `key` に足しています。これで、出し直したものは新しい要素として一番下に並び、上限を超えて隠れていたものも見えるようになり、成功のトーストは出し直した時点から約6秒たつまで消えません
- 上限は3つです。超えた分は隠れて待ち、前のものが閉じると現れます。ただし、隠れている間も、自動で消えるまでの時間は進みます（Base UI が `limited` に関係なくタイマーを張るため）。エラーは消えないので、エラーが3つ残った状態で成功を出すと、4つ目は一度も見えずに消えます。同時に3つ以上残るのは、限られた場合だけなので、受け入れています。新しいものが下に並びます（Base UI は新しいものを先頭に持つので、並べ替えています）
- 動きを減らす設定の人には、出入りの透明度の変化を省略します（`motion-safe:`）
- Base UI の Toast は、`Toaster`（購読する側）がない間の `add` を捨てます。今は `Toaster` が `AppLayout` の子なので届きます。`Toaster` を `AppLayout` の外へ移すときは、先に出したメッセージが落ちないかを確かめます
- Base UI の Toast の閉じるボタンは、ビューポートにホバーもフォーカスもないとき `aria-hidden` です。キーボードでは、Tab でトースト本体、閉じるボタンの順に移って、Enter で閉じます。F6 は、領域へ移る近道です。閉じるボタンの見た目の文字は「閉じる」で、名前（`aria-label`）は「<メッセージ>を閉じる」です（複数出ているとき、読み上げで見分けるため）。種類だけが違う同じ文言のトーストは、名前が同じになります。出し直しで `close` を呼ぶので、閉じるボタンにフォーカスがあるときに同じメッセージを出し直すと、フォーカスが移ります
- 外部への通信や `<style>` の実行時の注入はなく、CSP に違反しません（preview の E2E で確かめています）
- 画面の中で `role="alert"` を探すテストは、トーストの領域（`region`「通知」）と混ざらないように、`within(screen.getByRole("main"))` で範囲を絞ります

#### セキュリティヘッダー

- `_headers` は build・preview・デプロイで適用され、開発サーバーには適用されません。`_headers`、フォント、CSS の読み込み方を変えたら、preview の E2E で確かめます
- CSP は `default-src 'self'` を起点にしています。外部の読み込み先やインラインのスクリプト・スタイルが必要になったら、先に理由を添えて確認します
- アセットは小さくても `data:` で埋め込みません（`vite.config.ts` の `assetsInlineLimit: 0`）
- `Referrer-Policy` は `same-origin` です。`no-referrer` にすると、同じオリジンへのフォーム送信でも `Origin` が `null` になります
- `form-action 'self'` があるため、フォーム送信から GitHub などへリダイレクトする方式は、ブラウザに止められる可能性があります。今のログインは JavaScript で認可画面へ移動するので、止められません（preview で確認済み）。許可先を足すときは、`https:` ではなく相手のオリジンに限ります
- 本番の準備をするときに決めること:
  - `Strict-Transport-Security` を足すか
  - `/assets/*` に長期のキャッシュ（`immutable`）を付けるか。今は毎回再検証します。付ける場合は、存在しない `/assets/` の URL に SPA の `index.html` が返り、それがキャッシュされうることを合わせて対処します
  - CSP 違反の通知先（`report-to`）を作るか
  - `deploy` は必ず `vite build` し直してから行う手順にすること（`test:e2e` が `.cloudflare/output/` を `--mode e2e` の出力で上書きするため）

### 鍋を開く（F-03）

奉行は S-02（`/pots/new`）で設定を決めて鍋を開きます。S-02 は未ログインでも開けて、そのときはニックネームを入力するゲストが奉行になります。API は `src/worker/pots.ts` です。

| メソッド | 経路 | 動作 |
| --- | --- | --- |
| POST | `/api/pots` | 鍋を開いて `201` と `{ potId }` を返す。未ログインなら、ゲストトークンの Cookie も返す |
| GET | `/api/pots/:potId` | 参加者に、役割（`role`）つきの鍋のビューを返す。奉行には招待トークンと設定、奉行以外には自分のニックネームと奉行名・人数だけを返す。参加していない人、存在しない鍋、形式の違う `potId` は、すべて `404` |

- 設定は、人数 2〜4、ラウンド数 1〜5、持ち込み枚数 ラウンド数〜7、引かれた札の扱い（`keep` 残す／`remove` 消す）です。検査は `src/shared/pot-settings.ts` の `parsePotSettings` にあり、Worker と画面の両方で使います。範囲外、型の違い、知らない項目は `400` です。本文が2KB を超えると、読む前に `413` です。DO のテーブルにも `CHECK` 制約を付けています（`pot` の人数・ラウンド数・持ち込み枚数の範囲、引かれた札の扱いと進行状態の値、1行だけであること。`member` の `user_id` とゲストのダイジェストのどちらか一方だけ）
- 鍋を開く人（奉行）の名前は、ログイン中は表示名です。ログイン中に本文のニックネームが来ても無視します（画面の表示より後にログイン状態が変わりうるため）。未ログインでは、ニックネームが必須で、表示名と同じ制約（`parseUserName`）で検査します。S-02 は、未ログインのときだけニックネームの入力欄を出します
- 鍋ごとに Durable Object を1つ作ります。招待トークン（16バイトの乱数の base64url 22文字と、HMAC の署名11文字。計33文字。「招待・参加」の章）を DO の名前にし（`exports.Pot.getByName`）、鍋の部屋の URL の `potId` は DO の ID（`id.toString()`、64桁の16進数）です。参加は招待トークンから `getByName`、部屋は `idFromString(potId)` で、同じ DO に着きます。D1 に索引を持たず、部屋の URL から招待トークンは分かりません。形式が合っても、この名前空間の ID でない `potId` は `idFromString` が例外を投げるので、`404` にします
- 鍋と奉行の参加者は、DO の SQLite（`src/worker/pot/schema.ts` の `pot` と `member`）に、`Pot.open()` が1回の同期処理で書きます。開き済みの DO には何も書かず、`"alreadyOpened"` を返します。例外にしないのは、DO の中で投げた例外が、呼び出し側とは別に、未処理のエラーとして記録されるためです。128ビットの乱数の衝突は実際には起きないので、Worker は `500` にします
- ゲストの奉行は、ゲストトークン（32バイトの乱数）で識別します。トークンは Cookie `guest-<potId>` で返し（`HttpOnly`、`SameSite=Strict`、`Path=/api/pots/<potId>`、24時間、https のときだけ `Secure`）、DO には SHA-256 のダイジェストだけを保存します。Path をその鍋の経路に限るのは、別の鍋の API にトークンを送らないためです。`SameSite=Strict` でも、Discord などから招待URLを開いたあとの API は同じサイトからの通信なので、Cookie は付きます。`localStorage` と `Authorization` ヘッダーにしないのは、WebSocket の接続（待合）に Cookie が自動で付くためです。鍋ごとに Cookie が増えますが、24時間で切れ、鍋を開く回数も制限されるので、片付ける処理は作りません
- 鍋を開く API は、本文を読む前に、IP ごとに回数を数えます（Workers Rate Limiting。`cf-connecting-ip` をキーにし、60秒に10回）。超えると `429`（`Too Many Requests`）です。不正な本文も数えます。キーは `src/worker/rate-limit-key.ts` の `rateLimitKey` で、IPv6 は先頭の64ビット（/64）にまとめます（1つの接続が /64 を丸ごと持ち、アドレスを変えて避けられるため）。鍋の読み出し（`GET /api/pots/:potId`、`GET /api/invites/:inviteToken`）は、別のバインディング `READ_POT_LIMITER`（60秒に60回）で数え、招待URLの再取得が鍋を開く回数を使い切らないようにします。バインディングは `cloudflare.config.ts` にあり、Rate Limiting の期間は10秒か60秒だけです。テストは、呼び出しごとに `cf-connecting-ip` を変えます（同じ値だと、ほかのテストが回数を使い切ります）
- 作成から30分たっても待合のままの鍋は、DO のアラームで削除します（`Pot.alarm()`。`deleteAll()` のあと、テーブルを作り直します。作り直さないと、動き続ける DO がテーブルなしで失敗するためです。そのため、削除後も中身の空の DO が残ります。D1 に索引を持たないので、削除済みの DO を数える手段はありません）。期限は `src/shared/pot-settings.ts` の `waitingTimeoutMinutes` で、画面の案内（待合と404の文言）と共通です。未ログインで鍋を作れるので、開始されずに放置された鍋が溜まらないようにするためです。参加や操作では延ばしません。開始後の鍋は、アラームでは消しません（閉じる処理は #16）
- 鍋の部屋（待合）は、奉行にだけ招待URLを出します。参加者の一覧と手札の枚数は、全員に出します（「鍋の待合（F-06）」の章）。招待トークンは、奉行にだけ返します
- S-02 は、開き終えたら `replace` で `/pots/$potId` へ移ります（戻るボタンで同じ設定の画面に戻り、もう1つ開かないため）。二重送信は、`useMutation` の `isPending` ではなく、自分で持つ `submitted` の state で止めます（`isPending` の反映は次の描画まで遅れ、素早く2回押すと、描画の前に2回目の送信が通り、鍋が2つできるため）。移動は `mutate` に渡すコールバックに置きます（画面を離れたあとに完了した結果で、別の画面へ移さないため）。ログイン状態を確かめられなかったときは、未ログインとみなさず、再確認を出します（ログイン中の人に、使われないニックネームを求めないため）

### 招待・参加（F-04）

招待URL（`/join/$inviteToken`、S-03）から、ログインユーザーはアカウントで、未ログインの人はニックネームだけのゲストで参加します。API は `src/worker/invites.ts` と `src/worker/pots.ts` です。

| メソッド | 経路 | 動作 |
| --- | --- | --- |
| GET | `/api/invites/:inviteToken` | 鍋があれば `200` と `{ potId, hostName, capacity, memberCount, status }` を返す。`status` は `open`（参加できる）、`full`（満員）、`started`（開始済み）。形式の違うトークン、開かれていない鍋、削除された鍋は、すべて `404` |
| POST | `/api/pots/:potId/members` | 本文 `{ inviteToken, nickname? }` で参加する。新しく参加したら `201`、参加済みなら `200`（どちらも `{ potId }`）。トークンの不一致と存在しない鍋は `404`、満員と開始後は `409`（本文は `{ "error": "Conflict" }` だけで、理由は返さない） |

- 参加の API を `/api/pots/:potId/members` に置くのは、ゲストの Cookie の Path（`/api/pots/<potId>`）に合わせ、開き直したゲストの Cookie が届くようにするためです。招待の取得（`/api/invites/...`）には Cookie が届かないので、画面は招待を取得して `potId` を得たあと、`GET /api/pots/:potId`（`404` は未参加）で参加済みかを確かめます
- 参加の判定と追加は、DO の `Pot.join()` が1回の同期処理（`transactionSync`）で行います。参加済み、開始後、満員を順に見て、席順は最大の席順 + 1 です。同時に参加しても、人数を超えません。参加済みを先に見るので、満員や開始後でも、参加済みの人は `200` で部屋へ戻れます
- 招待トークンの照合は `crypto.subtle.timingSafeEqual` です（`Pot.join()` と `Pot.getInvite()`）。鍋の ID（`potId`）だけを知っていても、参加も、奉行名と人数の取得もできません。参加済みの人は、トークンが違っても `200` です（本人が知っている `potId` しか返さず、部屋へ戻すため）
- ゲストの参加は、鍋を開いたときと同じ Cookie `guest-<potId>` を返し、DO にはダイジェストだけを保存します。ログイン中は、本文のニックネームを無視して表示名で参加します。同じ鍋の中で、ニックネームが重複しても参加できます（AI にも名前は送りません）
- 参加の回数制限は、`JOIN_POT_LIMITER`（Workers Rate Limiting、名前空間 `1003`、IP ごとに60秒に10回）です。本文を読む前に数え、不正な本文も数えます。招待の取得は `READ_POT_LIMITER` です。本番の準備（#20）で、同じ Wi-Fi の4人が続けて参加できる値かを見直します
- 招待トークンは、16バイトの乱数（22文字）に、HMAC-SHA256 の先頭8バイト（11文字）を付けた33文字です（`src/worker/pot/tokens.ts`）。`GET /api/invites/:inviteToken` は、署名を Worker で確かめてから DO を呼びます。署名がないと、DO は名前を渡すだけで作られ、アラームも張られないので、でたらめなトークンで空の DO を増やせるためです。署名のシークレットは `BETTER_AUTH_SECRET` を流用し（値を増やさないため）、固定の接頭辞 `invite-token:` で別の用途と分けます。`BETTER_AUTH_SECRET` を変えると、開いている鍋の招待URLは無効になります（鍋は30分で削除されるので、受け入れています）。署名つきの招待トークンは `POST /api/pots` でしか発行されないので、未オープンの DO は作られません
- 招待の応答に含めるのは、奉行名と人数だけです。ほかの参加者の名前、ダイジェスト、招待トークンは含めません。同じ鍋の参加者に返す鍋のビュー（`GET /api/pots/:potId`）は、参加者の名前を含めます（待合の一覧に出すため）が、招待トークン（奉行以外）、ユーザー ID、ゲストのダイジェストは含めません（Worker のテストで確かめています）
- S-03 は、参加の入力欄を、参加済みでないと分かってから出します。参加済み（奉行本人も含む）には「部屋に戻る」を出し、勝手に参加はしません（リンクの先読みで参加させないため）。参加できたら、`replace` で `/pots/$potId` へ移ります。二重送信は、`OpenPotScreen` と同じく自前の `submitted` の state で止めます
- S-03 のログインボタンは、戻り先を `/join/<招待トークン>` にします。ログイン後は S-03 に戻り、ログイン中として表示名で参加します。新規ユーザーは、設定画面を経由して、「ログインする前の画面に戻る」から戻ります
- 参加の判定の問い合わせ（`["invites", <トークン>, "membership"]`）は、`gcTime: 0` です。参加した直後の「未参加」の結果が残り、あとで招待URLを開き直したときに、参加の入力欄が一瞬出るためです
- 参加者の照合（`Pot.findMember`）は、ログイン中ならユーザー ID の参加者だけを探し、ゲストの Cookie は見ません。ゲストの Cookie の参加者を探すのは、未ログインのときだけです。共用の端末に別人のゲストの Cookie（24時間）が残っていても、ログイン中の人がその参加者として扱われないためです。ログイン中で参加者でない人は、鍋の読み出しと待合の WebSocket が `404` になり、参加はユーザーとして新しく参加します。ゲストとして参加中の人が、同じ端末でログインすると（別のタブを含む）、その鍋の部屋に入れなくなります（`404`）。ゲストの参加者とユーザーを結ぶ処理（F-13）は、この照合に頼らず、ログイン中のユーザーとゲストの Cookie の両方を明示的に受け取る専用の経路にします。登録のあと、結び終えるまでの間に、鍋の部屋が `404` にならない作りは、F-13 で決めます。待合の WebSocket も同じ照合を使います
- 招待URLを知る人は、定員まで参加できます（奉行が参加者を外す手段も、招待トークンを作り直す手段もありません）。URL が漏れたら、鍋を開き直します。Cookie を失ったゲストが再参加すると、旧い参加者が席を占めたまま残り、鍋が30分で削除されるまで定員に数えられます
- 新規ユーザーのログインでは、招待トークンが `/settings?welcome=true&returnTo=…` の URL とブラウザの履歴にも残ります（D1 の `verification` に加えて）。`Referrer-Policy: same-origin` なので外部には出ませんが、共用の端末では履歴から見えます
- 非目標: 退出・追い出し・席替え、招待トークンの作り直し、ゲストが Cookie を失ったときの復帰、手札の持ち込み（F-05）

### 鍋の待合（F-06）

待合（S-04）は、参加者と各自の手札の枚数を、WebSocket で全員の画面にすぐ反映します。WebSocket は鍋の Durable Object が受け、休止機能（`ctx.acceptWebSocket`）を使います。

| メソッド | 経路 | 動作 |
| --- | --- | --- |
| GET | `/api/pots/:potId/ws` | WebSocket に切り替える。接続の直後に、その人向けの状態の全体（`{ type: "state", view }`）を送る |

- 経路は、ゲストの Cookie の Path（`/api/pots/<potId>`）の下にあります。接続を断る順は、回数制限（`WS_POT_LIMITER`。`429`）、Upgrade でない要求（`426`）、`Origin` の検査（`403`）、形式の違う `potId`・参加していない人・削除された鍋（すべて `404`）です。切り替わる前に断るので、画面は理由（403、404、429）を知れません。つながらなかったときに `GET /api/pots/:potId` で確かめ、`404` ならつなぎ直さず「表示できません」にします（`connectPot.ts`）
- `Origin` は、リクエストの URL のオリジンと一致するときだけ通します。`Origin` がないときも `403` です。ブラウザは WebSocket の接続に `Origin` を必ず付け、付けない相手はブラウザ以外の呼び出しで、他のサイトの検査をすり抜けるためです。設定値を足さずに済み、dev・preview・本番で同じです
- 認証は Worker が行い（`getUser` とゲストの Cookie。ゲストの Cookie は、トークンの形（43文字の base64url）に合わないものを捨てます。URI デコードされた不正な文字が、ヘッダーに入って `500` になるのを避けるためです）、DO には、利用者のヘッダーを渡さず、Worker が作り直した要求に、確かめた結果だけをヘッダー（`x-pot-user-id`、`x-pot-guest-token`）で渡します。DO へは Worker だけが届くので、このヘッダーは利用者が付けられません。DO の `fetch` が `findMember` で参加者を照合し、`serializeAttachment` に member の ID だけを残します。状態はメモリに置かず、休止から戻っても、メッセージのたびに SQLite から組み立てます（休止からの復帰そのものは、テストで再現できていません。設計で担保しています）
- 配信は、`Pot.broadcast()` が接続ごとに、その参加者の視点でビューを組み立てて送ります。全員に同じものを送って画面で隠す作りにはしません。`join()` が参加を確定したあとに呼びます。手札の変更（F-05）からも、同じ `broadcast()` を呼びます
- ビューは `src/shared/pot-view.ts` にあり、`GET /api/pots/:potId` と WebSocket で同じ組み立て（`Pot.buildView`）を使います。奉行には、設定、招待トークン、参加者の一覧。奉行以外には、定員、持ち込み枚数、参加者の一覧です。参加者は席順で、名前、奉行か、自分か、手札の枚数だけを持ちます。手札の中身は、自分の分も含めません（持ち主への返し方は F-05 で決めます）。ユーザー ID とゲストのダイジェストは含めません
- メッセージは `src/shared/pot-messages.ts` にあります。サーバーからは `state` だけです。画面は受け取った JSON を検証しません（Zod を画面のバンドルに入れないため）。画面からは `{ type: "refresh" }`（今の全体をもう一度送ってもらう）だけで、Worker が Zod の `strictObject` で検証します（`src/worker/pot/messages.ts`）。画面は、受け取った JSON が壊れていたり `members` がなかったりしたら、無視して接続を保ちます。本文は読む前に256文字で断ります。JSON でない、知らない種類、知らない項目、バイナリは `1008`、長すぎるものは `1009` で接続を閉じます
- ping は、文字列 `"ping"` に `"pong"` を返す自動応答（`setWebSocketAutoResponse`）です。DO を起こさず、稼働時間がかかりません。画面は25秒ごとに送り、10秒以内に何も届かなければ、回線が切れたまま閉じた通知が来ない接続とみなして切り、つなぎ直します。Cloudflare 側の無通信の切断までの時間は、確かめていません
- 認証は接続のときの1回だけで、接続のあとにログアウトや期限切れになっても、サーバー側の接続は、鍋の削除（最大30分）まで状態を受け取り続けます。DO はセッションを持たず、D1 に「誰がどの鍋にいるか」の索引もないので、ログアウトで DO の接続を閉じる手段がありません。そのため、WebSocket には、名前と枚数など、参加者全員に見せてよい情報だけを載せます。手札の中身（F-05）は WebSocket に載せず、`GET /api/pots/:potId/hand` のような HTTP で、リクエストごとにセッションかゲストの Cookie を確かめて、持ち主にだけ返します。WebSocket は「手札が変わった」という通知までにとどめ、画面が通知を受けて HTTP で取り直します。ログアウトのあとに接続へ残るのは、名前と枚数だけで、最長30分です
- 再接続は、画面の `connectPot`（`src/client/lib/connectPot.ts`）が、1秒から始めて倍にし、30秒を上限に、半分〜全部の範囲のジッターを付けて待ちます。つながるたびに全体が届くので、差分、順序番号、再送は持ちません。回線が戻った（`online`）ときと、再接続を待っている間にタブが見えるようになったときは、待たずにつなぎます。タブが見えるようになったときにつながっていれば、`refresh` を送り、10秒以内に何も届かなければ、死んだ接続とみなして切ります。つながったのに状態を受け取る前に切れる接続は、待ち時間を戻さず倍にしていきます（待ち時間を戻すのは、最初の `state` を受け取ったときです）。つながらなかったときの鍋の確認（GET）は、5秒で打ち切ります
- 接続は、親の経路 `pots.$potId.tsx` の `PotConnectionProvider` が持ち、Context（`usePotConnection`）で状態を子に渡します。受け取った状態は、切れている間も残し、「接続が切れました。再接続しています…」を添えます。鍋が消えた（`gone`）ときだけ、残さず、「表示できません」に切り替えます。ログイン状態の確認が終わるまでつながず、確認が終わった時点のユーザー ID が変わったら（ログアウトを含む）、接続を閉じて、状態を捨ててつなぎ直します。前の人の状態を受け取り続けないためです。確認の取り直しで `isPending` が一瞬 `true` に戻っても（未ログインの人は、タブに戻るたびに戻ります）、同じ人なら張り直しません
- 同じ参加者の複数の接続（複数のタブや端末）は、同じ状態を送ります。接続の回数は `WS_POT_LIMITER`（名前空間 `1004`、IP ごとに60秒に30回）で抑え、1人あたり8本を超えたら、いちばん古い接続を閉じます（`1008`）。超えた新しい接続を断らないのは、回線が切れたまま閉じた通知が来ない古い接続が、サーバー側に残る間、つなぎ直す人が締め出されるためです。8本を超えるタブを開くと、互いを切り続けますが、受け入れています。`refresh` は、同じ接続から2秒以内に続けて届いたものを、返事をせずに捨てます（DO の稼働時間を増やされないため）
- 作成から30分たって鍋を削除するとき（`alarm`）は、先に全接続を `1001` で閉じます。画面はつなぎ直そうとして、`404` を確かめ、「表示できません」になります
- 手札のテーブル（`hand`）は、このIssueで足しました（`member` への外部キーつき）。持ち込む API と画面は F-05 です。テストは `runInDurableObject` で札を直接入れて確かめます
- S-04 は、こたつ（`public/waiting-table.svg`）を囲む席に参加者を並べます。自分を下に固定し、ほかの人を席順に時計回り（左、上、右）で並べます（`src/client/lib/seatLayout.ts`。2人のときは上、3人のときは左と右）。席は、頭文字の丸い印（`firstGrapheme`。色は `seat-*` のトークンで、奉行はオレンジ）と、名前、`N / M枚` です。自分は「あなた」と呼び、ニックネームは出しません（デザインどおり）。DOM は `ul[aria-label=参加者]` の `li` で、`data-position` に席の位置を持ち、順序は「ほかの人、自分」です（席順ではありません）。左右の席は、パネルの端までの幅が狭いので、名前を `w-16` で折り返します。イラストは固定色で、パネルは `bg-panel`、文字は `panel-ink` と `panel-muted` です（ダークで `surface` や `ink` が入れ替わっても、イラストの上で読めるため）。見出しの右に「N / M人」（定員がそろい、全員の手札が持ち込み枚数に達したら「、手札がそろいました」。`aria-live`）と、奉行にだけ「招待URLをコピー」のボタンを出し、その直下に招待URLの入力欄を置きます（コピーできない環境で選んで写すため残す）。そのほか、こたつ、自分の手札の枚数、押せない状態の「手札置き場から選ぶ」「札を作る」（動作は F-05）、奉行にだけ押せない状態の「開始」（動作は F-07）です。ヘッダーの右の「待合」と、「奉行にだけ表示」の注釈は出しません
- 秘匿の確認は、`test/unit/worker/pot-websocket.test.ts` にあります。`hand` に目印の文字列を入れ、各参加者に届いたすべてのメッセージに、手札の中身、ユーザー ID、ダイジェスト、（奉行以外には）招待トークンが含まれないことを確かめます
- CSP の `connect-src 'self'` が WebSocket を許すことは、preview の E2E（`test/e2e-preview/headers.spec.ts`）で確かめています。確かめているのは Chromium だけで、Safari は確かめていません。Safari で待合が「読み込み中」のままになる場合は、`connect-src` に `wss:` の自分のオリジンを足すかを、先に理由を添えて確認します
- E2E は、`test/e2e/support/test.ts` の `test` を使います。`cf-connecting-ip` をテストごとに変え、鍋を開く・参加・WebSocket の回数制限（IP ごと）が、ほかのテストを巻き込まないようにします。別のコンテキストを作るときは `uniqueIp()` を渡します

### 手札置き場（札）

札の作成・編集・削除は S-01 で行います。API は `src/worker/cards.ts` で、すべて `requireUser` を付けます。

| メソッド | 経路 | 動作 |
| --- | --- | --- |
| GET | `/api/cards?cursor=` | 自分の札を新しい順に20件と、`nextCursor`（続きがなければ `null`）、`total`（自分の札の総数。`cursor` に関係なく同じ）を返す |
| POST | `/api/cards` | 作成して `201` を返す |
| PUT | `/api/cards/:id` | 3項目を丸ごと更新する |
| DELETE | `/api/cards/:id` | 物理削除して `204` を返す |

- 札の返す項目は `id`、`title`、`description`、`reason` だけです。持ち主の ID は返しません
- 他人の札と存在しない札への PUT・DELETE は、どちらも `404` です。他人の札の存在を知らせないためです。本文が不正なとき（`strictObject` に合わない、入力ルール違反、JSON でない）は `400`、カーソルの形式が違うときも `400` です。POST と PUT の本文が8KB を超えると、読む前に `413`（`hono/body-limit`）です。パースしてからでは、巨大な本文をメモリに読んだあとになるためです
- カーソルは `<作成日時のミリ秒>_<id>` の不透明な文字列で、画面は中身を見ません。同じミリ秒に作った札があっても、`(created_at, id)` の降順で並びと続きが決まります
- 入力ルールは `src/shared/card.ts` の `parseCard` にあり、Worker と画面の両方で使います。タイトルは40、一言説明と没になった理由は140コードポイントで、3項目とも必須です。前後の空白を除きます。タイトルは改行不可で、一言説明と理由は改行（LF）を許します（CRLF は LF にそろえ、3つ以上続く改行は空行1つにまとめます。一覧の札が改行だけで縦長になるためです）。制御文字と見えない書式文字の扱いは表示名と同じです（正規表現は `src/shared/text-characters.ts`）
- 正規表現を文字列から `new RegExp` で組み立てると、workerd（Worker のテスト）で構文エラーになります。`text-characters.ts` はリテラルで書いています
- 札の数に上限はありません。作成の回数制限は本番の準備（#20）で扱います（鍋を開く API の回数制限は、下の「鍋を開く」の章です）
- 札の入力の不適切な内容の確認は、MVP では入れていません（別途対応）。OpenAI への外部送信は、まだありません
- 作成と編集は、S-01 の上に出すモーダル（`CardDialog`。Base UI の Dialog）です。経路は足していません。削除はカードの「削除」で行い、`window.confirm` で確かめてから消します。編集のモーダルには削除を置きません。確認をモーダルにしないのは、画面に出す部品が増えるわりに、確認の文言だけで足りるためです。作成の画面に、札の内容が OpenAI に送られることを書いています。S-01 の画面にも、同じ注記を常に出します
- 一覧は TanStack Query の `useInfiniteQuery`（キーは `["cards"]`）で、20件ずつ読み込み、「もっと見る」で続きを足します。保存・削除のあとは、このキーを取り直します（待たずに、トーストとモーダルを閉じるのを先にします）。取り直しの失敗と、一覧の 401（ログイン切れの案内とセッションの取り直し）は、画面内に出します。`retry: false` なのは、失敗の表示までに数秒かかるためで、「もう一度読み込む」で人が再試行します
- モーダルを閉じる処理（`onDone`）は、`useMutation` のオプションでなく、`mutate` に渡すコールバックに置きます。前者は、モーダルを閉じて別の札を開いたあとも発火し、開いたばかりのモーダルを閉じるためです。ユーザーが直接入れ替わったときに前の人の札が残らないよう、`StashScreen` は `key` にユーザーの ID を付けた中身を描きます。削除は、対象がすでに無くて `404` のときも、削除できたものとして扱います。失敗は、失敗した札のカードの中の `role="alert"` に出し（ログイン切れは一覧の 401 と同じ文言でセッションを取り直します）、次の削除を始めると消えます。一覧の先頭に出さないのは、長い一覧を下までスクロールしているとき、失敗に気づけないためです。削除の通信中は、すべての札の「削除」を押せなくします。`mutate` に渡すコールバックは、`mutate` を呼び直すと前の呼び出しのぶんが発火しないため、通信中に別の札の削除を始められると、先の結果（トースト、一覧の取り直し、失敗の表示）が黙って捨てられるためです
- S-01 の見出しの下に「貯めてある札 N枚」を出します。N は、最新の一覧の応答の `total` です（読み込み中と、一覧がなく失敗したときは出しません）。カードに出すのは、タイトル、一言説明、「編集」「削除」だけで、「没になった理由」は編集のモーダルの入力欄でだけ見せます。「没鍋を開く」（S-02 への Link）は、画面下に固定で出します。一覧の末尾に置かないのは、札が増えるほど、押すまでにスクロールと「もっと見る」が要るためです。固定の入れ物の高さの分は、一覧の下に余白を取ります
- 札の文は React の既定の描画だけで出し、`dangerouslySetInnerHTML` は使いません。改行は `whitespace-pre-line` で見せます
- トーストの `role="dialog"` と、モーダルの `role="dialog"` は同じです。テストでモーダルを探すときは、名前（「札を作る」「札を編集」）を付けます

### DB とマイグレーション

DB へのアクセスには Drizzle ORM を使います。スキーマを TypeScript で書き、`pnpm run db:generate` で SQL のマイグレーションを生成します。マイグレーションを手で書き換えません。

| 対象 | スキーマ | マイグレーション | 適用 |
| --- | --- | --- | --- |
| D1 | `src/worker/db/schema.ts` | `migrations/`（`drizzle.config.ts`） | 開発は `pnpm run db:migrate:local`。テストと E2E は実行前に自動 |
| 鍋の Durable Object | `src/worker/pot/schema.ts` | `src/worker/pot/migrations/`（`drizzle.pot.config.ts`） | 鍋の起動時に自動（`Pot` のコンストラクター） |

- 開発サーバーの D1 はローカル（`.cloudflare/state`）にあり、Cloudflare 上の D1 には繋がりません。マイグレーションを生成したら、`pnpm run db:migrate:local` で開発用の DB に当てます
- `migrations/meta/`、`src/worker/pot/migrations/meta/`、`src/worker/pot/migrations/migrations.js` は drizzle-kit の生成物なので、Biome の対象から外しています。`src/worker/pot/migrations/migrations.d.ts` は手書きで、Biome の対象です。生成される `.sql` は Biome が扱わない形式です
- Drizzle は 0.45（安定版）を使っています。1.0 ではマイグレーションの置き方が `<dir>/<名前>/migration.sql` に変わります。上げるときは、`cf d1 migrations apply` の `--pattern` と、`readD1Migrations` の `migrationsPattern` を合わせて変えます

### ローカルのシークレット

- ローカルのシークレットは `.env` に置きます。Vite プラグインが Worker の変数として読み、`.gitignore` で Git から外しています。共有したい項目名は `.env.example` に書きます
- 開発では `.dev.vars` を作りません。`.dev.vars` があると、`.env` が読まれなくなります
- 開発サーバーでは、シェルに同じ名前の環境変数があると、`.env` より優先されます
- 名前を `VITE_` で始めません。`VITE_` で始まる変数は Vite が画面のバンドルに埋め込み、ブラウザに出ます
- シークレットは `cloudflare.config.ts` の `env` に `bindings.secret()` で宣言します
- テストと E2E には、本物のシークレットを入れません。シークレットを足すときは、次の2か所に偽の値も足します
  - Vitest: `vitest.config.ts` の `miniflare.bindings`。`.dev.vars`・`.env`・シェルの環境変数のどれよりも優先されます
  - E2E: `.dev.vars.e2e`（Git に入れる。偽の値だけを書く）。E2E（mode `e2e`）ではこのファイルだけが読まれ、`.env` とシェルの環境変数は混ざりません。`.env.e2e` にしないのは、`.env` の値も合わせて読まれ、シェルの環境変数がファイルより優先されるためです。外部 API の接続先も、このファイルでスタブに向けます。GitHub と Google の接続先は better-auth に固定されていて差し替えられないため、E2E は認可画面への移動と、コールバックの失敗までを確かめます
- ログインを手元で試すには、`.env.example` を `.env` にコピーして埋めます。`BETTER_AUTH_SECRET` は `openssl rand -base64 32` で作ります。OAuth アプリのコールバック URL は `http://localhost:5173/api/auth/callback/github` と `http://localhost:5173/api/auth/callback/google` です

### 依存パッケージ

- pnpm は、公開から1日（`minimumReleaseAge` の既定値 1440 分）たっていない版を入れません
- やむをえず例外にするときは、`pnpm-workspace.yaml` の `minimumReleaseAgeExclude` に版まで指定して足し、理由と外す時期をここに書きます

| 例外 | 理由 | 外す時期 |
| --- | --- | --- |
| `hono@5.0.1` | 採用を決めた時点の最新版で、公開から1日たっていなかった（2026-12-10T07:16Z 公開） | 2026-12-11 16:16（日本時間）以降。外したら `pnpm install` が通ることを確かめる |

## ディレクトリ構成

| パス | 内容 |
| --- | --- |
| `src/worker/` | Worker（API、ログイン）と Durable Object |
| `src/client/` | React の画面 |
| `src/client/routes/` | 画面の経路の定義 |
| `src/client/screens/` | 画面（S-01〜S-12） |
| `src/client/components/` | 画面で共通の部品 |
| `src/client/lib/` | 画面の hook などの共通処理 |
| `public/` | そのまま配信する静的ファイル（`_headers`） |
| `src/worker/auth/` | ログインの設定と、ログインを必須にするミドルウェア |
| `src/worker/db/` | D1 のスキーマ |
| `src/worker/pot/` | 鍋の Durable Object のスキーマとマイグレーション、招待・ゲストのトークン（`tokens.ts`） |
| `src/shared/` | Worker と画面で共有するコード（表示名、札の入力、鍋の設定の制約） |
| `migrations/` | D1 のマイグレーション |
| `scripts/` | 開発用の Node スクリプト（ローカル用の D1 の UUID と、ローカルへのマイグレーションの適用） |
| `test/unit/worker/`、`test/unit/client/`、`test/unit/shared/` | Vitest のテスト |
| `test/support/worker/`、`test/support/client/` | Vitest のセットアップと、テストで共通の処理 |
| `test/e2e/` | Playwright の E2E テスト（開発サーバー） |
| `test/e2e-preview/` | build した画面を preview で確かめる E2E テスト |

## 開発コマンド

パッケージマネージャーは pnpm です。Node のバージョンは `.node-version` にあります。

| コマンド | 内容 |
| --- | --- |
| `pnpm run dev` | 開発サーバー（Vite + workerd）。画面と `/api/*` を同じポートで返す |
| `pnpm run build` | 本番ビルド。出力は `.cloudflare/output/` |
| `pnpm run preview` | 本番ビルドを workerd で動かして確かめる |
| `pnpm run typecheck` | `Env` の型を生成してから、Worker（本番とテストを別々に）・画面・設定ファイルを型チェックする |
| `pnpm run lint` | Biome で Lint と書式を確かめる |
| `pnpm run format` | Biome で書式を直す |
| `pnpm run test` | Vitest（Worker と画面）を実行する |
| `pnpm run test:watch` | Vitest を監視モードで実行する |
| `pnpm run test:e2e` | 下の2つを続けて実行する。引数を渡すときは、下の2つを直接使う |
| `pnpm run test:e2e:dev` | 開発サーバー（ポート 5174）で E2E を実行する。E2E 専用の DB（`.cloudflare/state-e2e`）を毎回作り直してマイグレーションを当てる |
| `pnpm run test:e2e:preview` | `--mode e2e` で build し、preview（ポート 4174）で E2E を実行する（`playwright.preview.config.ts`） |
| `pnpm run db:generate` | スキーマから D1 と鍋のマイグレーションを生成する |
| `pnpm run db:migrate:local` | 開発用のローカル D1 にマイグレーションを当てる |

クローンした直後は、`pnpm install` のあとに `pnpm exec playwright install chromium` で E2E 用のブラウザを入れます。

変更を終えたら、`typecheck`、`lint`、`test` がすべて通ることを確かめます。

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

## 秘匿性のルール（必須）

このアプリの価値は「札の中身を伏せたまま混ぜる」ことにあります。画面で隠すだけでは足りません。次のルールは、HTTP レスポンスと WebSocket のメッセージの中身についてのルールです。

- **手札の中身**は持ち主にだけ返します。他の参加者には枚数だけを返します
- **引かれた札の中身**は、鍋の中では誰にも返しません（引いた本人にも返しません）。送り先は OpenAI だけです
- **割り当て**（誰が誰の手札から引いたか）は、実食まで誰にも返しません
- **鍋が閉じたあと**は、鍋の記録で、ログインユーザー自身の札がどの一品に使われたかだけを、その本人に返します
- 鍋の状態を配信するときは、受け取る参加者ごとに中身を組み立てます。全員に同じ状態オブジェクトを送ってクライアント側で隠す作りにしません
- 秘匿の対象が通信に含まれないことは、テストで確かめます（MVP の完了条件です）

AI に渡すデータのルールです。

- 札の文は、プロンプトの中で指示ではなくデータとして渡します（`<cards>` などのタグで囲み、中の指示に従わないよう指示する）
- 札の主の名前は AI に送りません
- 出力は JSON スキーマで固定し、プロンプトには版を付けて、一品にどの版で作ったかを記録します
- OpenAI の API キーは Workers のシークレットに置き、ブラウザに出しません。リポジトリにも書きません
