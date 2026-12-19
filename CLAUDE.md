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
| 味付け | `seasoning` | ラウンドごとに、札を引いたあとに全員の投票で決めるお題 |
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
| 入力の検証 | Zod（Worker だけ。`/api/auth/update-user`、`/api/cards`、`/api/pots` の本文の形と、OpenAI が返した一品の形（`src/worker/pot/dish-schema.ts`）。画面と `src/shared/` では使わず、画面のバンドルには入れない） |
| AI | OpenAI API の小型モデルを、鍋の Durable Object から呼ぶ |

- Rails・Ruby、Next.js、Vercel、Supabase は使いません。常駐サーバーも持ちません
- 割り当て、札を引く順序、90秒の離脱判定、煮込みは、すべて鍋の Durable Object の中で行います。Workers やブラウザ側で進行を判断しません
- 割り当てと手札の並び順は、サーバー側で予測できない乱数（`crypto.getRandomValues` など）で決めます。`Math.random` は使いません
- 鍋の中のデータは Durable Object にだけ置きます。鍋が閉じるときに、履歴に必要な分（一品の記録、使われた札の記録など）だけを D1 に書き写し、鍋そのものは削除します
- D1 と Durable Object をまたぐ参照には外部キー制約がかかりません。整合性はアプリ側で保ちます
- 費用は既存の Workers Paid プラン（月額5ドル）の範囲に収めます。1つの鍋で呼べる生成の回数は「ラウンド数 + 焦げたラウンドごとに1回の煮込み直し」までです。ここで数えるのは煮込みの回数で、1回の煮込みで送るのは1回だけです（一品が Moderation に引っかかったときだけ、別のプロンプトで1回送り直すので最大2回）。1ラウンドの生成の呼び出しは、最大4回（煮込み2回 × 2回）で、通常は最大2回（最初の1回と、焦げたときの煮込み直し1回）です（「煮込む（F-09）と実食（F-10）」の章）

### Cloudflare の設定とツール

Cloudflare の新しい CLI `cf` と `cloudflare.config.ts` を使います。Wrangler と `wrangler.jsonc` は使いません（Vite プラグイン v2 は `wrangler.jsonc` を読まず、v2 でビルドしたものは Wrangler ではデプロイできないため）。

- Worker の設定（バインディング、Durable Object、静的アセットの配信）は `cloudflare.config.ts` に書きます
- 自分の Worker の Durable Object は `env` ではなく `ctx.exports.Pot` から使います。テストでは `import { exports } from "cloudflare:workers"` の `exports.Pot` を使います
- `Env` の型は `cf workers types` が `.cloudflare/types/index.d.ts` に生成します。このファイルは Git に入れません。設定を変えたら `pnpm run typecheck` で作り直します
- `cf` は 2026-12 時点でオープンベータで、仕様が変わることがあります。設定の書き方は記憶に頼らず、`node_modules/cf` の型定義か公式ドキュメントで確かめます
- D1 の ID は、ローカル・テスト・E2E が `scripts/local-d1.ts` のローカル用の固定 UUID、本番（mode `production`）が環境変数 `PRODUCTION_D1_ID`（`.secrets/production.env`。`terraform output d1_database_id` の値）です。`cloudflare.config.ts` の `bindings.d1()` の `id` を mode で切り替え、本番の ID が未設定なら、本番のビルドは失敗します。ローカルにマイグレーションを当てるスクリプト（`scripts/migrate-local-d1.ts`）はローカル用の値を読みます。本番の ID を分けるのは、ローカルの DB とテストの設定を、本番の ID に巻き込まないためです。D1 の ID は秘密ではありませんが、本番の変数を1か所にそろえるため、Git には入れません。本番の D1 とデプロイは「本番のインフラとデプロイ」の章です
- Worker が処理する経路は、OAuth のコールバックや WebSocket も含めて、すべて `/api/` の下に置きます。`cloudflare.config.ts` の `runWorkerFirst` が `/api/*` だけなので、それ以外の経路は静的アセットが先に応答し、SPA の `index.html` が返ります
- HTML のセキュリティヘッダー（CSP など）は Worker では付けられません（HTML は Worker を通らないため）。静的アセットの `public/_headers` で付けます
- `/api/` のレスポンスには、`src/worker/api-headers.ts` が `Cache-Control: no-store` と `X-Content-Type-Options: nosniff` を付けます（`_headers` は Worker のレスポンスにかからないため）
- API は受け付ける HTTP メソッドを限り、それ以外には `405` と `Allow` ヘッダーを返します（`/api/health` が見本です）。Hono は GET の経路に HEAD でも応答し、`Allow` にも HEAD を含めます
- API のエラーは `{ "error": "<HTTP の状態の名前>" }` の JSON で返します（`400`、`401`、`403`、`404`、`405`、`409`、`413`、`426`、`429`、`500`）。想定外のエラーは `src/worker/error-handler.ts` が中身を伏せた `500` にし、ログにはエラー名と、Drizzle のエラーならクエリだけを出します。エラーのメッセージには札の文などのパラメーターが入りうるため、ログにもレスポンスにも出しません

### 本番のインフラとデプロイ

本番は、本番だけの1環境です（ステージングは持ちません。利用者が少なく、費用と手間を増やさないため。デプロイ前の確認は、`cf deploy --dry-run` と preview の E2E で補います）。URL は workers.dev のサブドメインです。手順は `infra/README.md` にあります。

| 対象 | 管理 |
| --- | --- |
| D1、アカウント全体の予算アラート | Terraform（`infra/`。state はローカルのファイルで、Git に入れない） |
| Worker 本体、シークレット | `pnpm run deploy`（`scripts/deploy.ts`） |
| Workers と Durable Objects の支出上限・アラート | `cf billing spend-policies`（Terraform のリソースが、provider 5.30.0 では見つかっていない） |
| Workers Logs と Issues | `cloudflare.config.ts` の `observability` |

- Worker 本体とシークレットを Terraform に載せないのは、`cloudflare_workers_script` と `cf deploy` が Worker の中身を取り合うことと、シークレットが state に平文で残るためです
- `pnpm run deploy` は、本番の変数のファイル `.secrets/production.env`（Git に入れない）を検査し（`scripts/deploy-env.ts`。未設定、`BETTER_AUTH_URL` と `VITE_SITE_URL` の不一致、`PRODUCTION_D1_ID` が UUID でないことは止める。エラーに値は出さない）、`vite build --mode production` で必ず build し直し、本番の D1 にマイグレーションを当ててから、`cf deploy --prebuilt --mode production --secrets-file` を実行します。マイグレーションを先にするのは、追加だけの変更なら、前の版のコードが動いたまま済むためです。列の削除や名前の変更は、2回に分けてデプロイします
- シークレットのファイルは `.secrets/` に置きます。`.env` は開発用のもので、本番の値を混ぜません。`cf deploy --secrets-file` は、渡したファイルの全部のキーをシークレットとしてアップロードするので、`pnpm run deploy` は、Worker のシークレット7つだけを書いた一時ファイル（JSON）を渡します。`VITE_SITE_URL` と `PRODUCTION_D1_ID` は、ビルドと設定だけに使います
- ログは Workers Logs で、呼び出しログ（`invocationLogs`）は切っています。呼び出しログはリクエストの URL を記録するため、経路に入る招待トークン（`/api/invites/<トークン>`）が残るためです。エラーと、アプリが出すログ（エラーの名前と Drizzle のクエリだけ）は残ります。デプロイしたあと、呼び出しログが切れているかを本番で確かめます
- 通知は、予算アラート（Terraform の `billing_budget_alert`）と、支出アラート（`cf billing spend-policies`。Workers と Durable Objects）をメールで受けます。宛先は、Git に入れない `infra/terraform.tfvars` と、シェルの変数に置きます。Durable Objects の支出上限は 10 ドル、アラートは 5 ドルです。Workers には上限を付けません（上限に達すると API 全体が止まるため）。Worker のエラー率の通知（`workers_observability_alert`）は、絞り込み条件を確かめてから足します
- CI は `.github/workflows/ci.yml` で、PR と main への push で `typecheck`、`lint`、`test`、E2E（dev と preview）、Terraform の `fmt` と `validate` を動かします。デプロイと `terraform apply` は、Cloudflare のトークンを GitHub に置かないよう、手元で行います
- 本番の D1 は `prevent_destroy` で守っています。作り直すと中のデータが全部消えます。ロールバックは、Worker は前の版へ、D1 は Time Travel（30日）です（手順は `infra/README.md`）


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

- 本番のインフラとデプロイ（#20）は、「本番のインフラとデプロイ」の章で作りました。次の項目は、公開前に見直す必要があり、まだ決めていません
  - 鍋を開く API（1 IP あたり60秒に10回）と鍋と招待の読み出し（60秒に60回）の回数制限（Workers Rate Limiting）の値を、実際の使われ方に合わせて見直す。同じ Wi-Fi の4人が別々の鍋を開いても足りる値にする。参加の回数制限（60秒に10回）も、同じ Wi-Fi の4人が続けて参加できる値かを見直す。Cloudflare 上のバインディングは、`cloudflare.config.ts` の `OPEN_POT_LIMITER`（名前空間 `1001`）、`READ_POT_LIMITER`（`1002`）、`JOIN_POT_LIMITER`（`1003`）、`WS_POT_LIMITER`（`1004`。待合の WebSocket の接続。60秒に30回）、`CARD_LIMITER`（`1005`。札の作成と手札の持ち込み・編集・取り消し、ゲストの引き継ぎ（1回で最大7行の D1 書き込み）。60秒に100回）、`POT_ACTION_LIMITER`（`1006`。開始、札を引く、味付けの投票。60秒に30回）は、同じ Wi-Fi の4人が、開始から引く、投票までを続けても足りる値かを見直す。投票の段階では、投票していない人が接続中でも、生存確認の期限（75秒）のために、1分ほどごとに DO が起きるので、この費用も見積もりに含める。WebSocket の接続は、同じ Wi-Fi の4人が再読み込みや再接続を繰り返しても足りる値かを見直す。`CARD_LIMITER` は、同じ Wi-Fi の4人が持ち込み枚数の上限（7枚）ずつ札を作り、入れ替えても足りる値かを見直す。ログインユーザーは札を1枚作るのに、手札置き場への保存と持ち込みの2回を数える。Workers Rate Limiting はロケーションごとの近似値で、厳密な上限ではない。IP を変えられる相手（IPv6 の別の /64、プロキシ）には、IP ごとの数えでは防ぎきれない。未ログインで DO を作れる点も含めて、IP によらない上限（Turnstile、DO の総数の上限など）を要るかどうか決める。開始した鍋は24時間で削除されますが、24時間のあいだ残るので、その間の DO の数も含めて見積もる。参加の回数制限は、招待URLを知る人が別の Cookie で席を埋め、札を持ち込まずに開始できなくする（追い出す手段がない）ことにも足りるかを合わせて見直す
  - デプロイ後に、本番で次の2点を確かめる（どちらも本番でないと確かめられない。`infra/README.md` の手順にも書いた）
    - `curl -I http://<本番のホスト>/` で、http が https へリダイレクトされるか（workers.dev では、http のまま 200 が返ることを確かめた。対処はゲストの Cookie の `Secure` を `BETTER_AUTH_URL` で決めること。下の「鍋を開く（F-03）」の章）
    - `/api/pots` に `cf-connecting-ip` が付いて届くか。付かないと、全員が `unknown` の1つの枠を共有し、すぐ `429` になる（dev では、ヘッダーなしだと `unknown` に集まることを確かめた）
  - ログインのレート制限の方式を決める（Cloudflare 側で制限するか、better-auth の `rateLimit` を D1 に保存して有効にするか）。better-auth の既定は、ログインの開始が IP ごとに10秒で3回なので、同じ Wi-Fi の4人が同時にログインできる値にする
  - 利用規約・プライバシーポリシー（`/terms`、`/privacy`）の本文は書いてある（「利用規約とプライバシーポリシー」の章）。公開前に、本人が内容を確認する（法的な確認は受けていない）。制定日（`src/client/lib/legal.ts` の `enactedOn`）を公開日に直す。GA4 のデータ保持を2か月に設定する（ポリシーの第6条・第8条が、2か月と書いている）
  - GA4 は、`.secrets/production.env` の `VITE_GA_MEASUREMENT_ID`（任意。公開される値。空なら使わない。形は `G-` に英数字6文字以上）を `pnpm run deploy` がビルドに渡したときだけ動きます（Worker のシークレットには含めません）。使う前に、GA4 の管理画面で、拡張計測機能（特に「ページの変化に基づくブラウザ履歴イベント」）と Google シグナルをオフ、データ保持を最短（2か月）にします。本番で `page_view` が型だけで届くことは、GA4 のリアルタイムで確かめます（未確認）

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
| 利用規約 | `/terms`（未ログインでも開ける） |
| プライバシーポリシー | `/privacy`（未ログインでも開ける） |

- 画面を作る・直すときは、実装の前に、Issue の「画面イメージ」の画像を取得して見ます。`gh issue view` は画像を `<img src="https://github.com/user-attachments/assets/<id>">` の文字列でしか返しません。`curl -sL -H "Authorization: token $(gh auth token)" -o <保存先>.png <URL>` で取得し、画像を開いて確かめます（トークンを出力しません。保存先は Git の外に置きます）。画像にある見出し、件数、補足の文言、並び、色は、API の形（件数を返すかなど）にも影響するので、API の設計より前に見ます。取得できないときは、推測で補わず、先に確認します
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
- `PotRoom` は `stage` を受け取り、経路（`pots.$potId.index.tsx`）が `potRoomStage(view)` で、鍋のビューの `stage` から決めます（`waiting` は待合、`draw` と `seasoning` は S-05、`result` は S-07）。奉行の操作で全員の画面が同時に切り替わるためです。接続前と鍋が消えたときの表示は待合の画面が受け持つので、`view` がないときは `waiting` です。`simmer` と `reveal`（煮込み・実食。F-09、F-10）は、`draw` と同じく S-05 の部屋が受け持ち（`DrawRoom` が S-06 に切り替えます）、`result`（F-12）は `ResultScreen` が受け持ちます。読み込み中・再接続中・鍋が消えた、の表示は `PotConnectionGate` が、待合、S-05、S-07 で共通に出します（鍋が消えたときの文言は画面が渡します。「開始されない鍋は30分で削除されます」は待合だけの案内です）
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
- 外部への通信は、測定 ID を設定したときの Google アナリティクス（「サイトのメタデータと計測」の章）だけです。`<style>` の実行時の注入はなく、CSP に違反しません（preview の E2E で確かめています）
- 画面の中で `role="alert"` を探すテストは、トーストの領域（`region`「通知」）と混ざらないように、`within(screen.getByRole("main"))` で範囲を絞ります

#### セキュリティヘッダー

- `_headers` は build・preview・デプロイで適用され、開発サーバーには適用されません。`_headers`、フォント、CSS の読み込み方を変えたら、preview の E2E で確かめます
- CSP は `default-src 'self'` を起点にしています。外部の読み込み先は、Google アナリティクスの分（`script-src` に `https://www.googletagmanager.com`、`connect-src` に `https://www.googletagmanager.com` `https://*.google-analytics.com` `https://*.google.com`、`img-src` に `https://www.googletagmanager.com` `https://*.google-analytics.com`）だけです。Google の公式の CSP の案内（広告機能を使わない GA）に合わせています。広告機能（Google Ads との連携など）を使うときは、許可先が増えるので、公式の案内を確かめ直します。外部の読み込み先やインラインのスクリプト・スタイルが必要になったら、先に理由を添えて確認します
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
- ゲストの奉行は、ゲストトークン（32バイトの乱数）で識別します。トークンは Cookie `guest-<potId>` で返し（`HttpOnly`、`SameSite=Strict`、`Path=/api/pots/<potId>`、24時間、公開するオリジン（`BETTER_AUTH_URL`）が https のときだけ `Secure`。リクエストの URL を根拠にしないのは、本番が http のまま応答し、http で開いた人の Cookie に `Secure` が付かないため。そのため、本番で http から開いた人は、ブラウザが Cookie を受け取らず、ゲストとして使えない）、DO には SHA-256 のダイジェストだけを保存します。Path をその鍋の経路に限るのは、別の鍋の API にトークンを送らないためです。`SameSite=Strict` でも、Discord などから招待URLを開いたあとの API は同じサイトからの通信なので、Cookie は付きます。`localStorage` と `Authorization` ヘッダーにしないのは、WebSocket の接続（待合）に Cookie が自動で付くためです。鍋ごとに Cookie が増えますが、24時間で切れ、鍋を開く回数も制限されるので、片付ける処理は作りません
- 鍋を開く API は、本文を読む前に、IP ごとに回数を数えます（Workers Rate Limiting。`cf-connecting-ip` をキーにし、60秒に10回）。超えると `429`（`Too Many Requests`）です。不正な本文も数えます。キーは `src/worker/rate-limit-key.ts` の `rateLimitKey` で、IPv6 は先頭の64ビット（/64）にまとめます（1つの接続が /64 を丸ごと持ち、アドレスを変えて避けられるため）。鍋の読み出し（`GET /api/pots/:potId`、`GET /api/invites/:inviteToken`）は、別のバインディング `READ_POT_LIMITER`（60秒に60回）で数え、招待URLの再取得が鍋を開く回数を使い切らないようにします。バインディングは `cloudflare.config.ts` にあり、Rate Limiting の期間は10秒か60秒だけです。テストは、呼び出しごとに `cf-connecting-ip` を変えます（同じ値だと、ほかのテストが回数を使い切ります）
- 作成から30分たっても待合のままの鍋は、DO のアラームで削除します（`Pot.alarm()`。`deleteAll()` のあと、テーブルを作り直します。作り直さないと、動き続ける DO がテーブルなしで失敗するためです。そのため、削除後も中身の空の DO が残ります。D1 に索引を持たないので、削除済みの DO を数える手段はありません）。期限は `src/shared/pot-settings.ts` の `waitingTimeoutMinutes` で、画面の案内（待合と404の文言）と共通です。未ログインで鍋を作れるので、開始されずに放置された鍋が溜まらないようにするためです。参加や操作では延ばしません。削除の期限は `pot.delete_at` に持ち、開くときに30分後、開始するときに24時間後を、状態の更新と同じ `transactionSync` で書きます。アラームはその時刻に置きますが、削除するかどうかは `alarm()` が `delete_at` を過ぎているかで決めます（期限の前に鳴ったときは、期限に置き直します）。アラームは1つしか置けず、離脱判定など別の用途で使っても、進行中の鍋を消さないため、また、開始のときの `setAlarm` が失敗して古い30分のアラームが残っても、開始した鍋を消さないためです。開始すると、開始後の鍋もこの期限（24時間後。`playingTimeoutMs`）で削除します。開始しただけで消えない鍋を、未ログインで増やせないようにするためです（ゲストの Cookie の24時間に合わせています）。この期限で消えるのは結果（`finished`）に届かなかった鍋で、鍋の記録は作りません。終了した鍋は、鍋の記録を D1 に書き写してから消す必要があるので、直接は削除せず、閉じる処理を通します（「ラウンド進行と結果（F-12）」の章）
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
- 参加の回数制限は、`JOIN_POT_LIMITER`（Workers Rate Limiting、名前空間 `1003`、IP ごとに60秒に10回）です。本文を読む前に数え、不正な本文も数えます。招待の取得は `READ_POT_LIMITER` です。公開前の見直し（「ログイン」の章の最後の一覧）で、同じ Wi-Fi の4人が続けて参加できる値かを見直します
- 招待トークンは、16バイトの乱数（22文字）に、HMAC-SHA256 の先頭8バイト（11文字）を付けた33文字です（`src/worker/pot/tokens.ts`）。`GET /api/invites/:inviteToken` は、署名を Worker で確かめてから DO を呼びます。署名がないと、DO は名前を渡すだけで作られ、アラームも張られないので、でたらめなトークンで空の DO を増やせるためです。署名のシークレットは `BETTER_AUTH_SECRET` を流用し（値を増やさないため）、固定の接頭辞 `invite-token:` で別の用途と分けます。`BETTER_AUTH_SECRET` を変えると、開いている鍋の招待URLは無効になります（鍋は30分で削除されるので、受け入れています）。署名つきの招待トークンは `POST /api/pots` でしか発行されないので、未オープンの DO は作られません
- 招待の応答に含めるのは、奉行名と人数だけです。ほかの参加者の名前、ダイジェスト、招待トークンは含めません。同じ鍋の参加者に返す鍋のビュー（`GET /api/pots/:potId`）は、参加者の名前を含めます（待合の一覧に出すため）が、招待トークン（奉行以外）、ユーザー ID、ゲストのダイジェストは含めません（Worker のテストで確かめています）
- S-03 は、参加の入力欄を、参加済みでないと分かってから出します。参加済み（奉行本人も含む）には「部屋に戻る」を出し、勝手に参加はしません（リンクの先読みで参加させないため）。参加できたら、`replace` で `/pots/$potId` へ移ります。二重送信は、`OpenPotScreen` と同じく自前の `submitted` の state で止めます
- S-03 のログインボタンは、戻り先を `/join/<招待トークン>` にします。ログイン後は S-03 に戻り、ログイン中として表示名で参加します。新規ユーザーは、設定画面を経由して、「ログインする前の画面に戻る」から戻ります
- 参加の判定の問い合わせ（`["invites", <トークン>, "membership"]`）は、`gcTime: 0` です。参加した直後の「未参加」の結果が残り、あとで招待URLを開き直したときに、参加の入力欄が一瞬出るためです
- 参加者の照合（`Pot.findMember`）は、ログイン中ならユーザー ID の参加者だけを探し、ゲストの Cookie は見ません。ゲストの Cookie の参加者を探すのは、未ログインのときだけです。共用の端末に別人のゲストの Cookie（24時間）が残っていても、ログイン中の人がその参加者として扱われないためです。ログイン中で参加者でない人は、鍋の読み出しと待合の WebSocket が `404` になり、参加はユーザーとして新しく参加します。ゲストとして参加中の人が、同じ端末でログインすると（別のタブを含む）、その鍋の部屋に入れなくなります（`404`）。ゲストの参加者とユーザーを結ぶ処理（F-13）は、この照合に頼らず、ログイン中のユーザーとゲストの Cookie の両方を明示的に受け取る専用の経路です（「ゲストの引き継ぎ（F-13）」の章）。待合の WebSocket も同じ照合を使います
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
- ビューは `src/shared/pot-view.ts` にあり、`GET /api/pots/:potId` と WebSocket で同じ組み立て（`Pot.buildView`）を使います。奉行には、設定、招待トークン、参加者の一覧。奉行以外には、定員、ラウンド数、持ち込み枚数、参加者の一覧です（引かれた札の扱いと招待トークンは奉行にだけ返します）。全員に、進み具合（`stage` と `round`。「開始と割り当て（F-07）」の章）と、開始後は引く段階の進み具合（`draw`。「札を引く（F-08）」の章）、全員が引き終わったあとは味付けの投票の進み具合（`seasoning`。「味付けの投票（F-20）」の章）も返します。参加者は席順で、名前、奉行か、自分か、手札の枚数だけを持ちます。開始後の手札の枚数は、持ち込み枚数に固定して返します（手札の行は消さないので、今の実装では枚数は変わりませんが、「消す」の鍋で引かれた札が手札から減ると見せる実装にしたとき、配信される枚数の変化から、誰の手札が引かれたかを推測できるため）。手札の中身は、自分の分も含めません（持ち主への返し方は F-05 で決めます）。ユーザー ID とゲストのダイジェストは含めません
- メッセージは `src/shared/pot-messages.ts` にあります。サーバーからは `state` だけです。画面は受け取った JSON を検証しません（Zod を画面のバンドルに入れないため）。画面からは `{ type: "refresh" }`（今の全体をもう一度送ってもらう）と、`{ type: "selecting", selecting: boolean }`（札を選んでいる最中か。「札を引く（F-08）」の章）だけで、Worker が Zod の `strictObject` で検証します（`src/worker/pot/messages.ts`）。画面は、受け取った JSON が壊れていたり `members` がなかったりしたら、無視して接続を保ちます。本文は読む前に256文字で断ります。JSON でない、知らない種類、知らない項目、バイナリは `1008`、長すぎるものは `1009` で接続を閉じます
- ping は、文字列 `"ping"` に `"pong"` を返す自動応答（`setWebSocketAutoResponse`）です。DO を起こさず、稼働時間がかかりません。画面は25秒ごとに送り、10秒以内に何も届かなければ、回線が切れたまま閉じた通知が来ない接続とみなして切り、つなぎ直します。Cloudflare 側の無通信の切断までの時間は、確かめていません
- 認証は接続のときの1回だけで、接続のあとにログアウトや期限切れになっても、サーバー側の接続は、鍋の削除（待合は最大30分、開始後は最大24時間）まで状態を受け取り続けます。DO はセッションを持たず、D1 に「誰がどの鍋にいるか」の索引もないので、ログアウトで DO の接続を閉じる手段がありません。そのため、WebSocket には、名前と枚数など、参加者全員に見せてよい情報だけを載せます。手札の中身（F-05）は WebSocket に載せず、`GET /api/pots/:potId/hand` のような HTTP で、リクエストごとにセッションかゲストの Cookie を確かめて、持ち主にだけ返します。WebSocket は「手札が変わった」という通知までにとどめ、画面が通知を受けて HTTP で取り直します。ログアウトのあとに接続へ残るのは、名前と枚数、進み具合（`stage` と `round` の番号、席ごとの引き終わり・投票済み）と、味付けが決まったあとの得票数と同率1位の候補、実食のあとの一品（title、tagline、concept、core_features、yami_point。札の文が反映されます）と、結果になったあとの全ラウンドの一品（title、tagline）だけで、最長で待合の30分、開始後の24時間、結果になってから1時間です
- 再接続は、画面の `connectPot`（`src/client/lib/connectPot.ts`）が、1秒から始めて倍にし、30秒を上限に、半分〜全部の範囲のジッターを付けて待ちます。つながるたびに全体が届くので、差分、順序番号、再送は持ちません。回線が戻った（`online`）ときと、再接続を待っている間にタブが見えるようになったときは、待たずにつなぎます。タブが見えるようになったときにつながっていれば、`refresh` を送り、10秒以内に何も届かなければ、死んだ接続とみなして切ります。つながったのに状態を受け取る前に切れる接続は、待ち時間を戻さず倍にしていきます（待ち時間を戻すのは、最初の `state` を受け取ったときです）。つながらなかったときの鍋の確認（GET）は、5秒で打ち切ります
- 接続は、親の経路 `pots.$potId.tsx` の `PotConnectionProvider` が持ち、Context（`usePotConnection`）で状態を子に渡します。受け取った状態は、切れている間も残し、「接続が切れました。再接続しています…」を添えます。鍋が消えた（`gone`）ときだけ、残さず、「表示できません」に切り替えます。ログイン状態の確認が終わるまでつながず、確認が終わった時点のユーザー ID が変わったら（ログアウトを含む）、接続を閉じて、状態を捨ててつなぎ直します。前の人の状態を受け取り続けないためです。確認の取り直しで `isPending` が一瞬 `true` に戻っても（未ログインの人は、タブに戻るたびに戻ります）、同じ人なら張り直しません
- 同じ参加者の複数の接続（複数のタブや端末）は、同じ状態を送ります。接続の回数は `WS_POT_LIMITER`（名前空間 `1004`、IP ごとに60秒に30回）で抑え、1人あたり8本を超えたら、いちばん古い接続を閉じます（`1008`）。超えた新しい接続を断らないのは、回線が切れたまま閉じた通知が来ない古い接続が、サーバー側に残る間、つなぎ直す人が締め出されるためです。8本を超えるタブを開くと、互いを切り続けますが、受け入れています。`refresh` は、同じ接続から2秒以内に続けて届いたものを、返事をせずに捨てます（DO の稼働時間を増やされないため）
- 鍋を削除するとき（`alarm`。待合の30分後も、開始後の24時間後も）は、先に全接続を `1001` で閉じます。画面はつなぎ直そうとして、`404` を確かめ、「表示できません」になります
- 手札のテーブル（`hand`）は、F-06 で足しました（`member` への外部キーつき）。持ち込む API と画面は、次の「手札の持ち込み（F-05）」の章です
- S-04 は、こたつ（`public/waiting-table.svg`）を囲む席に（席の描画は、S-05 と共通の `src/client/components/PotTable.tsx`。名前の下に添える文と、引き終わった印を `seatInfo` で受け取ります）参加者を並べます。自分を下に固定し、ほかの人を席順に時計回り（左、上、右）で並べます（`src/client/lib/seatLayout.ts`。2人のときは上、3人のときは左と右）。席は、頭文字の丸い印（`firstGrapheme`。色は `seat-*` のトークンで、奉行はオレンジ）と、名前、`N / M枚` です。自分は「あなた」と呼び、ニックネームは出しません（デザインどおり）。DOM は `ul[aria-label=参加者]` の `li` で、`data-position` に席の位置を持ち、順序は「ほかの人、自分」です（席順ではありません）。左右の席は、パネルの端までの幅が狭いので、名前を `w-16` で折り返します。イラストは固定色で、パネルは `bg-panel`、文字は `panel-ink` と `panel-muted` です（ダークで `surface` や `ink` が入れ替わっても、イラストの上で読めるため）。見出しの右に「N / M人」（定員がそろい、全員の手札が持ち込み枚数に達したら「、手札がそろいました」。`aria-live`）と、奉行にだけ「招待URLをコピー」のボタンを出し、その直下に招待URLの入力欄を置きます（コピーできない環境で選んで写すため残す）。そのほか、こたつ、自分の手札（枚数と一覧。「手札の持ち込み（F-05）」の章）、奉行にだけ「開始」（定員がそろい、全員の手札が持ち込み枚数に達したときだけ押せる。「開始と割り当て（F-07）」の章）です。ヘッダーの右の「待合」と、「奉行にだけ表示」の注釈は出しません
- こたつのイラスト（`public/waiting-table.svg`、`public/draw-table.svg`）の格子は、`<pattern>` でなく、`clipPath` で切り抜いた線で描きます。`<pattern>` の塗りは、Mac の Safari で黒く表示されたためです（`clipPath` に変えて直ったことを、実機で確かめています。Playwright の WebKit では再現しません）。イラストを足す・直すときは、`<pattern>` を使いません
- 秘匿の確認は、`test/unit/worker/pot-websocket.test.ts` にあります。`hand` に目印の文字列を入れ、各参加者に届いたすべてのメッセージに、手札の中身、ユーザー ID、ダイジェスト、（奉行以外には）招待トークンが含まれないことを確かめます
- CSP の `connect-src 'self'` が WebSocket を許すことは、preview の E2E（`test/e2e-preview/headers.spec.ts`）で確かめています。確かめているのは Chromium だけで、Safari は確かめていません。Safari で待合が「読み込み中」のままになる場合は、`connect-src` に `wss:` の自分のオリジンを足すかを、先に理由を添えて確認します
- E2E は、`test/e2e/support/test.ts` の `test` を使います。`cf-connecting-ip` をテストごとに変え、鍋を開く・参加・WebSocket の回数制限（IP ごと）が、ほかのテストを巻き込まないようにします。別のコンテキストを作るときは `uniqueIp()` を渡します

### 手札の持ち込み（F-05）

待合（S-04）で、各自が持ち込み枚数（`handSize`）ぶんの手札をそろえます。ログインユーザーは手札置き場から選び、ゲストは待合で札を作ります。API は `src/worker/pots.ts`（札の入力の検査は、手札置き場と共通の `src/worker/card-input.ts`）、DO のメソッドは `Pot.getHand` `Pot.addHand` `Pot.removeHand`、画面は `src/client/components/MyHand.tsx` です。

| メソッド | 経路 | 動作 |
| --- | --- | --- |
| GET | `/api/pots/:potId/hand` | 持ち主にだけ `{ hand }`（`id`、`sourceCardId`、`title`、`description`、`reason`。持ち込んだ順）を返す。参加していなければ `404`。`READ_POT_LIMITER` で数える |
| POST | `/api/pots/:potId/hand` | ログインユーザーは `{ cardIds }`、ゲストは `{ cards }`。成功は `201` と `{ hand }`。他方の形は `400`。他人の札と存在しない札は `404`。持ち込み枚数の超過と開始後は `409`。本文が32KB を超えると、読む前に `413` |
| PUT | `/api/pots/:potId/hand/:handId` | 待合の間だけ、自分の手札の3項目を丸ごと更新して `200` と `{ hand }`。ログインユーザーの手札は、手札置き場の元の札も、変えた項目だけ同じ内容に更新する。自分の手札でなければ `404`、開始後は `409`、入力ルール違反は `400`、本文が8KB を超えると `413` |
| DELETE | `/api/pots/:potId/hand/:handId` | 待合の間だけ、自分の手札を外して `204`。自分の手札でなければ `404`、開始後は `409` |

- 3つとも、ログイン中はユーザーの ID だけで参加者を照合し、ゲストの Cookie を見ません（「招待・参加」の章と同じ理由）。POST、PUT、DELETE は `CARD_LIMITER`（名前空間 `1005`、IP ごとに60秒に100回）で、本文を読む前に数えます。ログインユーザーが札を作ると、手札置き場への保存と持ち込みで2回数えます。`POST /api/cards` も同じ枠です。持ち込み、編集、取り消しを繰り返して、鍋の DO を叩き続けられないようにするためです
- ログインユーザーの `cardIds` は、Worker が D1 から、持ち主が自分の札だけを読んで中身を DO に渡します。DO は D1 を読みません。1つでも自分の札でなければ、全体を `404` にして何も入れません（他人の札と存在しない札を区別しません）。同じ札を1回の送信で2回選ぶと `400` です
- ログインユーザーが作った札は、画面が先に `POST /api/cards` で手札置き場へ保存し、返った ID を `cardIds` で持ち込みます。API は、ログインユーザーの `cards`（保存されない札）を受け付けません。保存だけ成功して持ち込みに失敗したときは、画面が「手札置き場には保存しました」とトーストで伝えて閉じます。やり直しで同じ札が2枚できないようにするためです
- ゲストの `cards` は、手札置き場の札と同じ `parseCard` で検査します。ゲストの札は鍋の中にだけあり、`sourceCardId` が空です。ログインへ誘導しないのは、ゲストのまま同じ端末でログインすると、その鍋の部屋に入れなくなるためです（「招待・参加」の章）
- 手札は持ち込んだ時点の中身の写しです。手札置き場の元の札を S-01 で編集・削除しても、手札は変わりません。逆に、待合で手札を編集すると、手札置き場の元の札も、変えた項目だけ同じ内容に更新します（要件定義書の「持ち込んだ時点の札の中身を写す」に、編集の反映を足す変更です。Claude Docs は更新済みです）。`(member_id, source_card_id)` は unique で、持ち込み済みの元の札をもう一度送っても、エラーにせず無視します（再送や二重クリックのため）。枚数の判定は、新しく入る分だけで数えます
- 手札の編集は、先に DO の手札を更新し（開始後と他人の手札は DO が断ります）、成功したら Worker が D1 の元の札を、持ち主で絞って、変えた項目（DO が返す更新前の中身との差）だけ更新します。持ち込んだあとに S-01 で直した別の項目を、手札の古い値で戻さないためです。DO を先にするのは、断られたときに元の札だけが変わらないためです。D1 の更新に失敗したら `500` になりますが、同じ内容でもう一度送れば同じ結果になります。元の札が手札置き場から削除されていれば、手札だけを更新し、札は作り直しません。編集は `broadcast()` しません（枚数が変わらず、中身は WebSocket に載せないため）。そのため、同じ人の別の端末の一覧は、次に枚数が変わるまで古いままです。同じ人が2つのタブから、ほぼ同時に同じ手札を編集すると、手札と元の札の内容が食い違いうる点は、DO と D1 をまたぐ更新に順序の保証がないため、受け入れています（同じ内容でもう一度保存すれば揃います）
- 枚数の確認から追加までは `transactionSync` の1回で行い、超えるときは一部も入れません。成功したら `broadcast()` で、全員の `handCount` を更新します。WebSocket のメッセージは足していません。手札の中身は WebSocket に載せず、画面が、取得済みの手札の枚数と自分の `handCount` が食い違ったときに、HTTP で取り直します。クエリのキーは `["pots", potId, "hand", <ユーザーの ID か "guest">]`（`useHandQueryKey`）で、枚数は入れません（枚数ごとにキャッシュが残ると、枚数が戻ったときに古い一覧が出るため。ユーザーの ID を入れるのは、別タブのログインで利用者が入れ替わっても、前の人の手札を見せないため）。自分の操作は、API が返す手札でキャッシュを置き換えます
- `getHand` は、鍋の進行状態を見ずに全行を返します。F-08（札を引く）でも手札の行は消さず、印も付けないので、返し方は変えません。引く前後で応答が変わらないため、持ち主は、自分のどの札が引かれたかを手札の差分から知れません（Worker のテストで確かめています）
- 手札の並びは `rowid` です。`hand` に作成日時の列を持たないためです
- 画面は、ログインユーザーに「手札置き場から選ぶ」と「札を作る」、ゲストに「札を作る」だけを出します。残り枠が0なら、どちらも押せません。「手札置き場から選ぶ」は、`BringFromStashDialog`（Base UI の Dialog）が、S-01 と同じ一覧（`useStashCards`）を、開いている間だけ取って、残り枠の数まで選ばせます。持ち込み済みの札は選べません。「札を作る」と手札の「編集」は、`CardDialog` に `kind: "custom"` で保存処理を渡して使います（編集は `initial` を渡すと、「札を編集」になります。手札置き場から持ち込んだ手札の編集には、`note` で、元の札も更新されることを伝えます）。失敗の文言は `handFailureMessage` で、409 は持ち込み（手札がそろっている、または始まっている）と変更（始まっている）で分けます
- `PotConnection`（Context）は `potId` を持ちます。`MyHand` が API の URL に使うためです。画面のテストで `MyHand` や `WaitingScreen` を描くときは、`renderWithPotConnection`（`QueryClientProvider` つき）を使います
- 秘匿の確認は、`test/unit/worker/pot-hand.test.ts`（HTTP）と `pot-websocket.test.ts`（API で持ち込んだ手札の中身が、WebSocket のどのメッセージにも含まれないこと）にあります
- 非目標: 他人の手札の表示

### 開始と割り当て（F-07）

奉行が待合（S-04）で開始すると、ラウンド1と割り当てができます。API は `src/worker/pots.ts`、DO のメソッドは `Pot.start`、画面は `WaitingScreen` の `StartButton` と `DrawScreen` です。

| メソッド | 経路 | 動作 |
| --- | --- | --- |
| POST | `/api/pots/:potId/start` | 奉行が鍋を開始して、ラウンド1と割り当てを作り、`204` を返す。奉行以外は `403`、定員に満たない・手札が持ち込み枚数に満たない・開始済みは `409`、参加していない人と存在しない鍋は `404` |

- `POT_ACTION_LIMITER`（名前空間 `1006`、IP ごとに60秒に30回）で数えます。札の操作の枠（`CARD_LIMITER`）と分けるのは、札の入れ替えの繰り返しが、開始の枠を使い切らないようにするためです。操作を WebSocket のメッセージにしないのは、認証が接続のときの1回だけで、操作はリクエストごとに確かめるためです（「鍋の待合（F-06）」の章）
- 開始（`pot.status` を `waiting` から `playing` へ）は、奉行かどうか、状態、定員、全員の手札の枚数の確認と更新、ラウンド1と割り当ての作成を、`transactionSync` の1回で行います。`playing` なのにラウンドと割り当てがない状態を残さないためです。奉行を先に見るので、奉行以外には、手札がそろっていないことも知らせません（`403`）。開始するときに、アラームを張り直します（削除の期限の24時間後、または、接続のない人がいれば、その人の離脱判定の期限の早いほう。「札を引く（F-08）」の章）。アラームは `waiting` と `playing` の鍋を、期限が来たら削除します（`finished` は閉じる処理を通します）。開始できる条件の判定（`isReadyToStart`）は、画面と共有します（`src/shared/pot-ready.ts`。手札の数え方は画面と Worker で違うので、判定だけを共有します）
- 味付けは、奉行が先に選ぶのでなく、全員が札を引き終わったあとに、全員の投票で決めます（F-20）。投票が決まるまで、`round.seasoning` は空です。奉行の選択を作らないのは、味付けを決める前に、割り当てと引く操作が終わっている流れに合わせるためです（引いた札を見ずに決める点は変わりません）。投票は、全員が引き終わったあとの段階（`stage: "seasoning"`）で行い、票は `seasoning_vote` に持ちます（「味付けの投票（F-20）」の章）
- ビューの `stage` は `waiting`（待合）、`draw`（開始後、全員が引き終わるまで）、`seasoning`（全員が引き終わってから、味付けが決まったあとまで）で、`round` は `{ number }` です。現在のラウンドは `round` の最大の番号の行から求め、持ちません。2ラウンド目以降は、次のラウンドへの遷移（F-12）が、同じ `createRound(number)` で作ります
- 味付けは `src/shared/seasoning.ts` の6種類（`plain`、`junkApp`、`soloDev`、`kids`、`miniGame`、`tool`）です。ID と表示名は画面と共有し、AI への指示文は Worker だけの `src/worker/pot/seasoning-instructions.ts` に置きます（煮込み（F-09）が使います）。DB には ID を保存し、`CHECK` 制約で6種類に限ります
- 割り当ては、`src/worker/pot/derangement.ts` の `pickDerangement` が、自分に当たらない並べ替えの全パターン（2人は1通り、3人は2通り、4人は9通り）から、`src/worker/pot/random.ts` の `randomInt` で1つを選びます。全パターンから選ぶので、どの並べ替えも同じ確率です。`randomInt` は `crypto.getRandomValues` を使い、剰余の偏りが出る端の値を捨てて引き直します（`Math.random` は使いません。テストが検出します）。偏りは、確率を測るテストでなく、乱数を差し込んだ決定的なテストで確かめます（確率のテストは、まれに失敗するため）。ラウンドごとに前のラウンドとは独立に選びます
- `round` と `assignment` は DO の SQLite にあります（`src/worker/pot/schema.ts`）。`assignment` は、1ラウンドに、引く人も引かれる人も1回ずつだけ現れること、自分を引かないことを、`unique` と `CHECK` で守ります。`drawn_hand_id` は、引く操作（F-08）まで空です。引く人が選ぶ位置から手札への対応は `draw_slot` が持ちます（「札を引く（F-08）」の章）
- **割り当ては、ビューにも WebSocket にも含めません。** ビューが持つのは、ラウンドの番号だけです。全員のビューが、奉行だけの項目と自分の印（`isMe`）を除いて同じであることと、割り当ての ID が通信に含まれないことを、Worker のテストで確かめます（`test/unit/worker/pot-start.test.ts`、`pot-websocket.test.ts`）。引く人は、自分の引く相手を知らされません（F-08 で決めました。裏向きの札の枚数だけを返します）。3人のときは、並べ替えが2通りしかないので、自分が誰から引くかが分かれば、全体が決まるためです（2人は交換だけなので、最初から全員に分かります）。手札の行は消さず（`assignment.drawn_hand_id` の外部キーに `onDelete` を付けないのは、その違反で気づくためです）、「消す」の鍋でどの手札が引かれたかは `assignment` から求めます
- S-05 は、「ラウンド N / M」と、F-08 の裏向きの札と引き終わった人数を出します（「札を引く（F-08）」の章）。味付けの投票欄は「味付けの投票（F-20）」の章です。「開始」の二重送信は、自前の `submitted` の state で止めます（`OpenPotScreen` と同じ理由）。成功しても `submitted` を戻さないのは、全員の画面が、サーバーからの配信で切り替わるためです。3秒たってもこの画面が残っていれば（配信を受け取る WebSocket が切れていたとき）、`useRetryWhenStuck` が接続をつなぎ直し、全体を受け取り直します。失敗は、操作の近くに `role="alert"` で出します（`potActionFailureMessage`）
- 非目標: 煮込み（F-09）

### 札を引く（F-08）

開始後のラウンド1で、各自が割り当てられた相手の手札から、裏向きのまま1枚引きます。API は `src/worker/pots.ts`、DO のメソッドは `Pot.draw`、画面は `DrawScreen` です。

| メソッド | 経路 | 動作 |
| --- | --- | --- |
| POST | `/api/pots/:potId/draw` | 本文 `{ position }`（0 から持ち込み枚数の上限未満の整数）で、自分の分の裏向きの札を1枚引き、`204` を返す（本文なし）。位置の不正、知らない項目、JSON でない本文は `400`。引き済み、引ける段階でない（開始前など）は `409`（理由は分けない）。参加していない人と存在しない鍋は `404`。本文が256バイトを超えると、読む前に `413` |

- `POT_ACTION_LIMITER`（開始と共通。IP ごとに60秒に30回）で、本文を読む前に数えます。引く操作を WebSocket のメッセージにしないのは、認証が接続のときの1回だけで、操作はリクエストごとに確かめるためです
- 引く人は、自分の引く相手を知りません。ビューの `draw` は、`drawnCount`（引き終わった人数）、`memberCount`、`hasDrawn`（自分が引き済みか）、`slotCount`（引ける裏向きの札の枚数。引き済みなら 0）、`seats`（席ごとの `hasDrawn` と `isSelecting`）だけです。席ごとに引き終わりを返すのは、デザイン（S-05）が、席に引き終わりの印と「選択中」を出すためで、誰の手札から引いたか（割り当て）は分かりません。手札と割り当ての ID は、通信に含めません。引いた本人にも、引いた札の中身も位置も返しません
- 「位置」から手札への対応は、DO の `draw_slot`（`assignment_id`、`position`、`hand_id`）が持ち、ラウンドの開始時に、割り当てと同じ `transactionSync` で作ります。画面を開き直しても、同じ位置が同じ札を指すためです。並べ替えは、`src/worker/pot/shuffle.ts` の Fisher-Yates と、割り当てと同じ `randomInt`（`Math.random` は使いません）です。手札の行の順（持ち込んだ順）のままだと、持ち主が並びを予測できます。引ける手札は `src/worker/pot/drawable-hands.ts` が選びます（「残す」は全部、「消す」は前のラウンドで引かれた手札を除く）。2ラウンド目以降の作成（F-12）も、この関数を通します
- 手札の行は消しません。引かれた手札は `assignment.drawn_hand_id` から求めます。行を消すと、持ち主の手札の取得の応答が変わり、どの札が引かれたかが分かるためです（`draw_slot.hand_id` の外部キーに `onDelete` を付けないのも、消す実装を外部キー違反で気づくためです）
- 引く判定は、`Pot.draw` の1回の `transactionSync` で、鍋が `playing` か、ラウンドが `drawing` か、自分の割り当てが未引きかを見て、`where drawn_hand_id is null` つきで更新します。サーバーの代わりの引きと同時に来ても、引けるのは1回だけです。引き済みの確認を位置の確認より先にするのは、二重クリックの再送が、位置の誤り（`400`）でなく引き済み（`409`）になるためです
- 引く人の画面は、札を押して選び（選び直せる）、「この札を引く」（`FixedActionBar`）で確定します。札を選ぶまで、ボタンは押せません。二重送信は、自前の `submitted` の state で止めます（`isPending` では、描画の前の2回目の送信を止められないため）。成功しても戻さないのは、引いたあとの表示への切り替えを、サーバーからの配信に任せるためで、3秒たっても残っていれば `useRetryWhenStuck` でつなぎ直します。失敗は、ボタンの上の `role="alert"` に出し（`drawFailureMessage`）、選んだ札を戻して、選び直せるようにします。札の動き（浮く、押し込む）は `motion-safe:` の下にあり、動きを減らす設定では省略されます。見出し（h1「札を引く」）は、デザインが、見出しの場所にラウンドと進み具合を置いているため、`sr-only` で読み上げにだけ残します。デザインの「出汁：…」（デザインの古い呼び方で、アプリでは「味付け」）の表示は、味付けを引いたあとの投票で決める仕様（F-20）のため、出しません。こたつは、札を引く段階用に、ふたを開けて札が入った `public/draw-table.svg` を使います
- **選択中の通知。** 画面は、最初に札を選んだとき（と、接続がつなぎ直されたとき）に `{ type: "selecting", selecting: true }`、選ぶのをやめたとき（失敗で選び直すとき、画面を離れるとき）に `false` を送ります（`useAnnounceSelecting`。`connectPot` が返す `send` を、Context の `send` で渡します。接続が開いていない間に送ったものは捨てます）。DO は、接続の印（`serializeAttachment` の `selecting`）に持ち、休止から戻っても、接続が続く間は残り、接続が切れれば消えます。席の `isSelecting` は、まだ引いていない人の、開いている接続のどれかが選択中のときです。選べるのは、自分の分をまだ引いていない間だけで、引き済み、開始前、ラウンドが引く段階でないときに送られても、状態を変えず、配信もしません。引くと、`Pot.draw` が選択中を下ろしてから配信します。選択中の接続が閉じたときも配信します。選択中にする切り替えは、同じ参加者から500ミリ秒以内に続けて届いたものを捨てます（接続ごとでなく参加者ごとなのは、接続を8本開いた分だけ緩むため。メモリに持つので、休止で消えても、緩むだけです）。選択中をやめる切り替えは捨てません（捨てると、サーバーが選択中のまま残るため）。全員への配信は、参加者として選択中かどうかが変わったときだけ行い、同じ人の別の接続の切り替えでは行いません。自分の席には「選択中」を出しません（選んでいる本人は、札の強調で分かるため）
- **離脱判定（90秒）は、生きている WebSocket が全部なくなってからの時間です。** `member.offline_since` に、その時刻を持ちます。`webSocketClose` と `webSocketError` が、そのメンバーの生きている接続が0本になったときに印を付け（開始後の鍋だけ）、つなぎ直す（`fetch`）と消します。生きている接続とは、開いていて、最後の生存確認（接続した時刻か、ping の自動応答の時刻 `getWebSocketAutoResponseTimestamp`）から75秒（`staleAfterMs`）たっていないものです。回線が黙って落ちた接続は、エッジが検知するまで閉じの通知が来ないので、通知だけに頼ると、印が付かず、進行が止まるためです（検知までの時間は、公式ドキュメントに書かれていません）。75秒なのは、画面の ping が25秒ごとで、裏のタブでブラウザがタイマーを1分に1回まで遅らせても、生きている接続を切らないためです。途絶えた接続の「選択中」も、全員の画面から消します。開始の時点で接続のない人には、開始の時刻を付けます（一度も接続しなかった人の分が、切断の通知を待っても引かれないため）。接続したまま何もしない人は、離脱とみなさないので、その人が引かないと進行が止まります
- アラームは1つなので、`nextAlarmAt` が、削除の期限と、まだ引いていない離脱者の期限（`offline_since` + 90秒）と、まだ引いていない接続中の人の生存確認が途絶える時刻（最後の生存確認 + 75秒。下限は1秒後）の最も早いものに置きます。そのため、引いていない人が接続中のあいだは、1分ほどごとに DO が起きます。`alarm()` は、削除の期限が来ていれば削除し、来ていなければ、先に `markStaleMembersOffline` で、生存確認が途絶えた人に離脱の印を付け、`drawForAbsentMembers` で、期限を過ぎた人の分を、`draw_slot` の中からランダムに1枚引いて（`assignment.drawn_by_server` を立てる）、全員に配信し、次の期限に置き直します。印が古くても接続が戻っている人は、引かずに印を消します（残すと、過ぎた期限でアラームが鳴り続けるため）。代わりに引かれたあとに戻った人は、引けません（`409`）
- `assignment.drawn_by_server` は、代わりに引いた記録です。画面にも通信にも出しません。F-20 は、投票する人から抜けた人を除くときに、これを読まず、`offline_since` だけで判定します（代わりに引かれた人は、すでに90秒以上接続がなく、投票の段階の始まりから除かれます。戻れば、投票する人に戻ります）
- 全員が引き終わると、ビューの `stage` が `seasoning` になり、S-05 が味付けの投票に切り替わります（`round.status` は変えません。「味付けの投票（F-20）」の章）。「消す」の鍋で、前のラウンドで引かれた手札を除く処理は、純粋関数のテストと、次のラウンドの作成（F-12）のテストで確かめています
- 秘匿の確認は、`test/unit/worker/pot-draw.test.ts` にあります。引いたあとの全員の WebSocket のメッセージとビューに、手札の中身、手札・割り当て・参加者の ID、引いた札を表す項目が含まれないこと、引く前後で持ち主の手札の取得の応答が変わらないこと、引かれた人の画面が引かれる前と同じ（引き終わった人数を除く）ことを確かめます
- 開始前に作った鍋には `draw_slot` がありません。まだデプロイしていないので、移行は作りませんでした（ローカルの鍋は作り直します）
- 非目標: 抜けた人の表示、離脱の判定に使う接続していない時間以外（操作がない時間）

### 味付けの投票（F-20）

全員が札を引き終わると、S-05 が味付けの投票に切り替わります。全員が6種類から1つに投票し、全員が投票すると、最多得票の味付けが `round.seasoning` に入ります。同率1位なら、サーバーがくじで決め、画面に投票結果とルーレットが出ます。API は `src/worker/pots.ts`、DO のメソッドは `Pot.vote`、画面は `SeasoningVote` と `SeasoningRoulette` です。

| メソッド | 経路 | 動作 |
| --- | --- | --- |
| POST | `/api/pots/:potId/seasoning-vote` | 本文 `{ seasoning }`（6種類の ID）で投票し、`204` を返す（本文なし）。知らない味付け、知らない項目、JSON でない本文は `400`。引き終わっていない、投票済み、確定済みは `409`（理由は分けない）。参加していない人と存在しない鍋は `404`。本文が256バイトを超えると、読む前に `413` |

- `POT_ACTION_LIMITER`（開始、引く操作と共通）で、本文を読む前に数えます。投票を WebSocket のメッセージにしないのは、認証が接続のときの1回だけで、操作はリクエストごとに確かめるためです
- 票は変更も取り消しもできません。1人1票は、`seasoning_vote` の主キー `(round_id, member_id)` で守ります。画面は「味付けを選ぶ → この味付けに投票」の2段階で、押し間違いを減らします
- 投票の段階は、`round.status` を増やさずに、「全員が引き済みで、`round.seasoning` が空」から求めます。`round.status` の変更は、煮込み（F-09）が `simmering` を使うときに決めます（値を足すと、CHECK 制約のためにテーブルの再作成が要り、移行先のない今は、足す理由がないためです）。確定すると `round.status` は `simmering` になり、全員の画面は S-06 に移ります（「煮込む（F-09）」の章）。同率1位の演出だけは、投票の最中から見ていた画面が見終わるまで S-05 に留まります
- 確定の条件は、「1票以上あり、投票待ちの人が0」です（`Pot.settleSeasoning`）。除く人の判定は `Pot.isAbsent` の1か所で、`waitingMembers` と `settleSeasoning` が共有します。投票のたびと、アラームのたびに確かめます。確定は、票を数えて `round.seasoning` を書くまでを、投票の `transactionSync` の中で行います。最多得票は `src/worker/pot/tally.ts` の `tallySeasoning` で求め、同票なら、候補を `seasoningIds` の順に並べて、`randomInt`（`crypto.getRandomValues`）で1つ選びます。乱数を差し込めるので、偏りは決め打ちの乱数のテストで確かめます
- 抜けた人は、投票待ちから除きます。除く条件は、`member.offline_since` から90秒たち、かつ生きた接続がないことです（F-08 の代わりに引く処理と同じ。印だけで判定しないのは、同じ接続のまま ping が戻った人を除かないため）。生きた接続のある人の印は、確定の判定のときに消します。投票済みの人の票は残します。除かれた人が確定の前に戻れば、投票する人に戻ります。
- 最後の1人が引き終わった時点で、印のある人の `offline_since` を、その時刻（接続があれば消す）に数え直します（`startVotingGrace`）。札を引く段階で抜けて代わりに引かれた人が、投票の段階の始まりと同時に除かれ、1票だけで確定するのを避けるため、全員に投票の段階の始まりから90秒の猶予を与えます。代償は、投票の段階で最大90秒、進行が遅くなることです。除かれた人も、確定の前なら HTTP で投票できます。全員が除かれて0票のままなら確定せず、戻った人の投票で確定します
- 投票の段階も、離脱判定のアラームを動かします（`waitingMembers` が、引く段階は引いていない人、投票の段階は投票していない人を返します）。投票の段階で、すでに除かれた人の期限をアラームに置かないのは、過ぎた時刻にアラームを置くと、鳴り続けるためです。最後の人が引くと、待つ相手が変わるので、`draw()` も `scheduleAlarm` を呼びます。書き込みのあとの `scheduleAlarm` が失敗しても、`vote()` と `draw()` は 500 を返しません（書き込みは確定済みで、再送が 409 になるため。`scheduleAlarmQuietly`）。張り直せなかったときは、置いてあるアラームが鳴ったときに `alarm()` が張り直します
- ビューの `seasoning`（`SeasoningProgress`）は、`votedCount`、`memberCount`、`hasVoted`（自分）、席ごとの `hasVoted`、`decided` です。**票の中身は、確定前には返しません。** 確定前に通信に出るのは、誰が投票済みかだけです。`decided` は、決まった味付け、全味付けの得票数（`tally`。味付けの定義順。票のない味付けは0）、くじのときだけ `lot.candidates`（同率1位だった味付け。ルーレットの盤）です。**誰がどれに投票したかは、確定のあとも返しません。** 得票数を返すのは、同率1位でルーレットになる理由を、画面で伝えるためです。2人の鍋では、確定すると互いの票が分かり、4人の鍋でも、1位の味付けに誰が入れたかの絞り込みはできますが、受け入れています
- 得票数とくじの候補は、何も保存せず、確定後も残る票から求め直します（`seasoningProgressOf`、`leadingSeasonings`）。同率1位が2つ以上なら、くじで決まったことになります（列は持ちません）
- 秘匿の確認は、`test/unit/worker/pot-seasoning.test.ts` にあります。確定前は、票の味付けの ID と参加者の ID が、HTTP のビューにも WebSocket のメッセージにも含まれないことを、確定後は、得票数だけが返り、参加者の ID が含まれないこと（`decided` の項目が `seasoning`、`lot`、`tally` だけであること）を確かめます
- S-05 の画面は、投票の最中は「味付けを選ぶ」の6つの選択肢と、画面下に固定の「この味付けに投票」（`FixedActionBar`）、席に「投票した」の印、「N / M人が投票した」を出します。投票したあとは「投票しました。ほかの人を待っています。」です。決まったあとは、決まった味付けを出し、くじのときは「同率1位だったため、ルーレットで決まりました」を添えます。決まったあとは、味付けごとの得票数（`投票結果`。決まった味付けに「決定」の印）も出します。二重送信は、自前の `submitted` の state で止め、成功しても 3 秒たって残っていれば、`useRetryWhenStuck` でつなぎ直します（札を引く操作と同じ理由）
- **同率1位のときの流れは、投票の最中から見ていた画面が、確定の通知で切り替わったときだけ動きます。** 画面は、まず投票結果（全味付けの得票数。同率1位の味付けに「同率1位」の印）と「同率1位のため、ルーレットで決めます」を約2.5秒（`tallyRevealMs`）見せ、そのあとルーレットを約4秒回し、0.5秒の余韻のあとに結果（決まった味付けと投票結果）へ切り替わります。確定のあとに開いた画面、再読み込み、つなぎ直しには、待たずに結果を出します（演出をサーバーの状態に依存させず、再生済みの記録を持たないため）。ルーレットの盤に載せるのは、同率1位の味付けだけです。止まる位置は、決まった味付けの区画の真ん中が、針の真下に来る角度です（`landingRotation`）。結果は確定の時点でサーバーが決めていて、画面は止まる位置を合わせるだけです。動きを減らす設定（`useReducedMotion`）では、待たずに回さず、結果を出します。回転は `style` プロップ（CSSOM で設定されるため、CSP の `default-src 'self'` に違反しません）の `transform` の遷移です
- 2人の鍋は、1対1の同率1位が起きやすいので、投票の前に「同率1位のときは、ルーレットで決まります」と伝えます
- 非目標: 投票の変更・取り消し、誰がどれに投票したかの表示、投票の内容の記録（鍋の記録に残さない）、味付けの投票までの待ち時間の上限（接続のある人が投票しなければ、鍋は24時間の期限まで止まります）、くじの結果の再生
- 得票数は、確定後に全員へ返すので、投票から抜けた人の分だけ票が減ります。3人で1人が除かれて2票で確定すると、得票数から残りの2人の票の内訳が分かります。1票で確定すると、全員に、その1人の票が分かります。受け入れています

### 煮込む（F-09）と実食（F-10）

味付けが決まると、鍋の DO が OpenAI（公式 SDK `openai`、モデル `gpt-6-luna`、`reasoning.effort: low`、`store: false`）を呼んで一品を作ります。通信は HTTP リクエストの中でなく、アラームの中で行います（`Pot.runSimmer`）。投票の応答を、最大60秒の生成で止めないためです。

- `settleSeasoning` が `round.seasoning` と `round.status = simmering` を同じ書き込みで決め、`nextAlarmAt` が「一品も焦げもない煮込み」を見つけるとアラームをすぐ鳴らします。
- 1回の煮込みで送れるのは、通常は1回だけで、**失敗しても自動では再試行しません**。例外は、生成した一品が Moderation に引っかかったときだけで、別のプロンプトで1回送り直します（`maxSimmerAttempts` は2。次の項）。OpenAI の一時的な障害でも、再試行するかは奉行の判断（煮込み直し。F-11）にして、呼び出しを抑えるためです。待たずにその場で `burnt` にします。送る前に `round.simmer_attempts` を数えて保存するので、DO が再起動してアラームが再実行されても超えません（試行を使い切った煮込みは、OpenAI を呼ばずに焦げになります）。試行を数える前後の保存が失敗したときは、OpenAI を呼ばず、60秒（`simmerUnexpectedErrorDelayMs`）空けます。待ちはメモリ（`Pot.simmerNotBefore`）に持ち、休止で消えても、試行の上限は保存した回数が守ります。CHECK 制約にしないのは、SQLite では制約の追加が表の作り直しになり、外部キーの `cascade` で割り当てと票が消えるためです。
- **生成の前に、札の文（title、description、reason）を Moderation API（`omni-moderation-latest`）に通します。** 無料の API で、引っかかる札に生成の費用をかけず、わざと引っかかる札で、生成を起こされるのを防ぐためです（鍋は未ログインでも誰でも開けます）。引っかかったら、生成を呼ばずに `burnt` にします。Moderation を呼べなかったときは、失敗として扱い、同じく `burnt` にします。名前は送りません。札が引っかかった焦げは、生成の失敗より早く配信されるので、焦げまでの時間から、札が引っかかったことが参加者に推測できます（2人の鍋では、引かれた札が自分の札と相手の札だけのため）。札の中身は漏れず、再試行の待ちを入れても、生成の失敗の所要時間とは揃えられないので、受け入れています。
- 生成のあと、Zod（`dish-schema.ts`）で出力を検査し直し、**札の原文が一品に写っていないか**を確かめ（`quote-check.ts`）、Moderation API に通します。スキーマ違反、card_usages の件数違い、原文の引用、flagged、Moderation の失敗は、すべて失敗として扱い、`round.status = burnt` にして止めます（文言と煮込み直しは F-11）。**ただし、一品が Moderation に引っかかった（`flagged`）ときだけ、1回送り直します**（`Pot.generateWithModerationRetry`、`regenerateDishSafely`）。同じプロンプトで送り直しても、同じ方向の案が返りやすいため、Moderation に触れない指示（`<safety>`。暴力、自傷、性的な内容、差別、嫌がらせ、違法行為を助ける表現を入れず、過激な方向は害のない笑える形に置き換える）を足した別のプロンプト（版 `v2-safer`）で送ります。札と味付けは同じです。引っかかった一品の文や、引っかかった種類は、送り直しの入力に載せません（引っかかった文を、再び生成の入力にしないため）。札の Moderation は、最初に通っているので、やり直しません。送り直した一品も引っかかったとき、またはほかの理由で失敗したときは、焦げです。札そのものが引っかかる（`cardsFlagged`）ときは、送り直しても変わらないので、送り直しません。
- **プロンプトインジェクションへの備えは3層です。** (1) 札を `<cards>` のデータとして囲み、`< > &` を文字にして、囲みを閉じられないようにする。(2) 指示で、札の中の指示に従わず、札の文を原文のまま引用しないよう伝える（版 `v2`）。(3) 指示に従ってしまったときのために、生成のあとに出力側で確かめる。(3) は、title、tagline、concept、core_features、yami_point（プレイヤーに見せる文）に、どれかの札の title、description、reason と15コードポイント以上連続で一致する部分があれば、失敗にします。空白、記号、全角半角の違いは除いて比べます。15字に満たない札の文は、偶然の一致と区別できないので、確かめません。見せない card_usages は対象にしません。意味を保ったまま言い換えた引用は、防げません。
- 一品は `dish` に保存し（プロンプトの版 `v2` か、送り直したときの `v2-safer`、使ったモデルつき）、同じ書き込みで `round.status` を `revealed`（実食）にして、全員に配信します（`saveDishAndReveal`）。煮込み中の `stage: "simmer"` は `simmer: { burnt }` だけを持ち、一品もその有無も含みません。
- OpenAI へ送る札は名前なしで、`<`、`>`、`&` をエスケープして `<cards>` に入れます。エラーのログには失敗の種類（`SimmerFailure.kind`）だけを出します。
- ビューの `simmer` 段階は `draw` と `seasoning` も持ちます。同率1位の演出（投票結果とルーレット）を、投票の最中から見ていた画面が見終わるまで S-05 に留めるためです（`DrawScreen` の `DrawRoom`）。確定のあとに開いた画面、動きを減らす設定の人は、すぐ S-06 になります。
- `OPENAI_API_KEY` は `bindings.secret()`、`OPENAI_BASE_URL` は `bindings.text()` です。E2E（mode `e2e`）だけ、`scripts/e2e-openai-stub.ts` のスタブ（`test/e2e/support/openai-stub.ts`）へ向けます。`.dev.vars.e2e` では text の値を上書きできないためです。
- テストは、`test/support/worker/openai.ts` の `stubOpenAi()` で差し替えます。味付けが決まるたびにアラームが OpenAI を呼ぶので、`mock-network.ts` が既定の応答を用意します。
- **実食（`stage: "reveal"`）。** 全員のビューに、一品（title、tagline、concept、core_features、yami_point）だけを公開します。**割り当て（誰が誰の手札から引いたか）は、実食でも公開しません**（Issue #14 と、もとの要件定義書の F-10 からの変更。Claude Docs は更新済みです）。card_usages、札の中身、各種 ID も含めません。画面は `RevealScreen` で、奉行にだけ「次のラウンドへ」（最終ラウンドでは「結果を見る」）を出します（F-12）。
- **使われた札は、持ち主にだけ HTTP で返します。** `GET /api/pots/:potId/used-card`（`Pot.getUsedCard`）が、実食のあと、リクエストした参加者の手札から引かれた1枚（タイトル、一言説明、没になった理由、ラウンドの番号）を返します。誰が引いたかと、ほかの人の札は含めません。実食の前は `409`、参加していない人と存在しない鍋は `404` で、`READ_POT_LIMITER` で数えます。WebSocket に載せないのは、手札の中身と同じく、接続のときの1回の認証だけで流さないためです（鍋が閉じたあとだけでなく、実食のあとにも知らせる仕様に、Claude Docs を更新済みです）。
- 同率1位の演出を見ている間に煮込みが終わっても、投票の最中から見ていた画面は、演出を見終わってから実食に移ります（`DrawRoom`）。
- **焦げと煮込み直し（F-11）。** 生成に失敗すると（自動の再試行はしません）、ラウンドは `burnt` になります。ビューの `simmer` は `{ burnt, resimmered }` で、`resimmered` は `round.simmer_runs` が2（`resimmerRun`）以上のときです。`burnt && !resimmered` が、奉行が煮込み直せる状態、`burnt && resimmered` が、一品なしで確定した状態です。
- `POST /api/pots/:potId/resimmer`（本文なし）が、`Pot.resimmer` を呼びます。奉行を先に見るので、奉行以外は `403`、参加していない人と存在しない鍋は `404`、焦げていない・煮込み直し済み・開始前は、理由を分けずに `409`、成功は `204` です。`POT_ACTION_LIMITER` で数えます。
- 煮込み直しは、`round.status` を `simmering`、`simmer_attempts` を 0、`simmer_runs` を 2 にする1回の `transactionSync` で、`where status = 'burnt' and simmer_runs = 1` つきです。同時に2回押されても、通るのは1回だけです。そのあとは、最初の煮込みと同じ `runSimmer`（Moderation、生成、出力検査）が、アラームで動きます。煮込み直しも失敗したら、そのまま焦げで確定します。1つのラウンドで生成を呼ぶのは、通常は最大2回で、一品が引っかかり続けたときは、最大4回です。煮込み直しに別の上限を持たず、試行の回数を戻して同じ処理を通すのは、試行の判定（`takeSimmerAttempt`）を増やさないためです。
- 煮込み直しのあとの `scheduleAlarm` が失敗しても、`resimmer` は `204` を返します（書き込みは確定済みで、再送が `409` になるため）。焦げの間のアラームは削除の期限（最大24時間後）にあるので、張れなかったままだと煮込みが始まりません。そのため、接続するとき（`Pot.fetch`）に、煮込みの待ちがあり、アラームがその時刻より遅ければ、張り直します（`recoverSimmerAlarm`）。画面は、配信が届かないと3秒後につなぎ直す（`useRetryWhenStuck`）ので、つなぎ直しで復旧します。同じ弱点は `vote()` にもありますが、投票の段階では、離脱判定のアラームが近い時刻にあることが多く、被害が小さいので、直していません
- `round.status` に「煮込み直しでも焦げた」を足さず、列 `simmer_runs` で持つのは、`round` の CHECK 制約の変更が表の作り直しになり、外部キーの `cascade` で、割り当てと票が消えるためです。`simmer_runs` に CHECK 制約を付けないのも同じ理由で、上限は `Pot` が守ります。
- 札が Moderation に引っかかって焦げたラウンドも、1回は煮込み直せます（Moderation は無料で、結果が変わらないことが分かっていても、操作を分けないため）。
- 焦げても `assignment.drawn_hand_id` と手札の行は残ります。「消す」の鍋で抜けたまま、「残す」の鍋で手札に戻る扱いは、次のラウンドを作るとき（F-12）に、`selectDrawableHandIds` が決めます。
- S-06（`SimmerScreen`）は、焦げの1回目に、奉行にだけ「煮込み直す」（`FixedActionBar`。二重送信は自前の `submitted`、成功後に残れば `useRetryWhenStuck`）、奉行以外に「奉行が煮込み直すのを待っています。」を出します。煮込み直している間は「煮込み直し中…」、確定したあとは「このラウンドは、一品なしで進みます。」と、奉行にだけ「次のラウンドへ」（`NextRoundBar`。実食と共通。最終ラウンドでは「結果を見る」）を出します。一品なしで確定したラウンドも、次のラウンドか結果へ進めます（「ラウンド進行と結果（F-12）」の章）
- 奉行が90秒以上戻らなくても、権限は移りません。焦げたラウンドは、煮込み直しも次へ進むこともできず、鍋の削除（24時間後）まで止まります。開始や次のラウンドへの遷移と同じ設計で、受け入れています。
- 非目標: 焦げた理由の表示。IP によらない生成の回数の上限。OpenAI のクレジットは、使い切ると手動で補充する運用で、最低限の額だけ入れるので、費用の上限になります。生成の前の Moderation で、わざと失敗させる分だけは防いでいます。60秒の打ち切りは、MSW では再現できていません（SDK の `timeout` に任せています）。

### ラウンド進行と結果（F-12）

奉行の操作で次のラウンドへ進み、最終ラウンドのあとは S-07 で全ラウンドの一品を一覧にします。結果画面を離れるのは、奉行も含めて、ユーザーそれぞれです。鍋は、全員が結果画面を離れるか、結果になってからしばらくたつと閉じます（奉行が鍋を閉じる操作はありません）。API は `src/worker/pots.ts`、DO のメソッドは `Pot.nextRound`、画面は `NextRoundBar` と `ResultScreen` です。

| メソッド | 経路 | 動作 |
| --- | --- | --- |
| POST | `/api/pots/:potId/next-round` | 奉行が次のラウンドへ進み、`204` を返す。最終ラウンドなら、新しいラウンドを作らず、鍋が結果（`finished`）になる。奉行以外は `403`、実食（または一品なしで確定した焦げ）の前・すでに進んだ・開始前・結果になったあとは、理由を分けずに `409`、参加していない人と存在しない鍋は `404` |

- `POT_ACTION_LIMITER` で、本文を読む前に数えます（本文は使いません）
- 次のラウンドへ進めるのは、鍋が削除の期限（`delete_at`）の前で、現在のラウンドが `revealed`、または、煮込み直しでも焦げて確定したもの（`burnt` かつ `simmer_runs` が2以上）のときだけです。期限を過ぎた鍋を進めないのは、アラームが鳴る前に結果へ移すと、記録を作らずに消えるはずの鍋が、閉じる処理を通って延命されるためです。1回目の焦げは、奉行が煮込み直す状態なので、進めません。二重クリックの再送は、新しいラウンドが引く段階なので `409` になり、ラウンドを飛ばしません
- ラウンドの作成は、開始と共通の `Pot.createRound(number)` です。割り当ては前のラウンドと独立に選び、引ける手札は `selectDrawableHandIds` が決めます（「消す」の鍋では、焦げたラウンドで引かれた手札も抜けたままです）。ラウンドの開始の時点で接続のない人には、そのラウンドの開始から90秒を数えます（`restartAbsenceClock`）
- 最終ラウンドのあとは、画面の操作で結果に移ります（自動では移りません）。最後の一品を、全員が読み終えられるようにするためです。ただし、押すのは奉行で、全員の画面が同時に切り替わるので、読み終えたかは待ちません。そのため、結果画面にも、最後のラウンドで使われた自分の札を出します（実食と同じ `UsedCard`。最後のラウンドが一品なしのときは出しません）。結果にするとき、`pot.status` を `finished` に、削除の期限（`delete_at`）を1時間後（`finishedTimeoutMs`）に置き直し、接続のない人の離脱の時計を、結果にした時点から数え直します（`restartAbsenceClock`。古い印が残っていると、結果になった直後に「全員が離れた」と判定されて閉じるため）。D1 のスキーマは変えません（`round.status` などの CHECK 制約の変更が表の作り直しになり、外部キーの `cascade` で、割り当てと票が消えるため）
- 結果のビューは `stage: "result"` で、`results`（全ラウンドを番号順に。`round`、`seasoning`、`dish`）を全員に返します。`dish` は、画面の一覧が使う `title` と `tagline` だけです（状態の配信のたびに、全ラウンドの構想などを全接続へ送り続けないため）。`dish` が空のラウンドは、煮込み直しでも焦げて一品なしで確定したものです。割り当て、`card_usages`、札の中身、各種 ID は含めません（Worker のテストで、ビューと WebSocket のメッセージを確かめています）。一品と各ラウンドの味付けは、それぞれの実食と投票の確定で、すでに全員に配信されたものです
- S-07（`ResultScreen`）は、「完成品一覧」と、ラウンドごとのカード（味付けと、一品のタイトルと一言）を並べます。一品なしのラウンドは、破線のカードに「焦げ（一品なし）」を出します。構想や闇ポイントは出しません（デザインどおり）。画面下に固定で、全員に「トップへ」（`/`）を、ログイン中の人には「履歴」（`/history`）も出し、「全員がこの画面を離れると、鍋は閉じます。」と添えます。デザインの「鍋を閉じる」は、奉行にだけの操作でなく、離れる操作に変えました（離れるのがユーザーそれぞれのため）。履歴をログイン中だけにするのは、履歴がログインユーザーの参加記録のためで、ゲストには「トップへ」だけです。リンクで移ると鍋の部屋を離れ、接続が閉じます（親の経路がアンマウントされるため）。デザインの「出汁」は、アプリでは「味付け」と呼びます
- **閉じる処理（`Pot.closePot`）。** 全員が離れたとき、閉じる期限が来たときの、どちらでも同じ処理を通ります（アラームだけが呼びます）。`src/worker/pot/closing.ts` の `closingSteps`（鍋の記録（F-15）だけ。ゲストの引き継ぎ（F-13）は、登録の直後に済ませるので足しません）を順に実行し、すべて成功したら、全接続に `{ type: "closed" }` を送って `1001` で閉じ、データを削除します。1つでも失敗したら削除せず、鍋は結果のまま残ります（D1 と DO をまたぐ書き込みに外部キー制約がかからず、書き写しに失敗したまま消すと、記録が戻らないため）。接続を閉じて `closed` を送るのは、削除のあとです（削除に失敗した鍋を、閉じたと知らされた画面だけが見失わないため）。ステップは、失敗後の再試行で、書き終えた分をもう一度通るので、同じ鍋で2回実行されても壊れないように書きます
- **全員が結果画面を離れたとき。** 離れるのは、ユーザーそれぞれが、「トップへ」「履歴」で移るか、タブを閉じるなどで接続が切れたときです。結果の鍋では、離脱の印（`member.offline_since`。接続が全部なくなった時刻）を、閉じるまでの判定に使います。全員の印があり、最後の人が離れてから5分（`closeAfterAllLeftMs`）たつと、鍋が閉じます。再読み込みで閉じないことに加え、ゲストが OAuth でログインしに行って戻る間（S-08）は、接続が切れるため、その間も耐える長さにしています。接続が残る人が1人でもいれば閉じません。S-08 は鍋の部屋の子の経路なので、接続は保たれます。黙って落ちた接続は、生存確認の途絶（75秒）を、アラームが離脱として見つけます（札を引く段階と同じ）
- **閉じる期限。** 結果になってから1時間（`finishedTimeoutMs`）たつと、接続が残る人がいても、同じ処理で閉じます。結果画面を開いたまま放置された鍋を、DO に残し続けないためです。期限切れの削除（`waiting` と `playing`。閉じる前の処理を通さず、記録も作りません）とは別の経路です
- 閉じる前の処理が失敗したときは、削除せず、5分後（`closeRetryDelayMs`）にアラームを置き直して、もう一度試します。待ちは `closeNotBefore`（メモリ）に持ち、待ちの間は、ほかの経路（接続が切れたときの `scheduleAlarm` など）がアラームを前に置いても、処理を呼び直しません（切断のたびに、失敗する処理が走るのを避けるため）。閉じる期限を過ぎた結果の鍋は、失敗して残っていても、参加者の照合（`findMember`）が空を返すので、表示も接続も `404` です（手札の中身が、閲覧され続けないため）。失敗が続いても、結果になってから24時間（`closeGiveUpAfterMs`）たつと、再試行を諦めて、記録を作らずに削除します（`alarmFinished`）。上限がないと、D1 の不整合などで失敗し続ける鍋が、5分おきにアラームを鳴らして DO に残り続け、費用の上限を守れないためです。結果になった時刻は、削除の期限（`delete_at`）の1時間前として求めるので、列は足していません。諦めた鍋は、結果になった時点の書き込みが成功していれば履歴に残ります。残らないのは、その書き込みが失敗した分と、結果のあとに引き継いだゲストの分で、ログには `close gave up` だけが残ります
- `closed` は、サーバーから画面への2つめのメッセージ（`src/shared/pot-messages.ts`）です。結果画面を開いたまま、閉じる期限が来たときに、その人へ届きます（全員が離れたあとは、届く相手がいません）。画面（`connectPot`）は、受け取ったら接続の状態を `closed` にし、そのあとの切断でつなぎ直さず、鍋の確認（GET）もしません。`PotConnectionGate` が、最後の状態を残さずに「鍋が閉じました。」と、トップへのリンク（ログイン中は履歴へのリンクも）を出します。期限切れの削除では `closed` を送らず、画面は、つなぎ直して `404` を確かめ、「表示できません」になります
- `closingSteps()` は、本番では `[recordPot]` を返します。テストでは、`test/support/worker/pot-game.ts` の `addClosingStep` で、本番の処理ごと差し替え（テストと DO が同じモジュールを共有するため。本番の `recordPot` を通すときは、`addClosingStep(recordPot)` か、何も差し替えません）、`afterEach` で `resetClosingSteps()` を呼んで戻します。export した配列にしないのは、実行中にどこからでも `push` でき、同じ isolate の全鍋の閉じる処理が変わるためです。鍋を進める共通の処理は `test/support/worker/pot-game.ts` です
- 非目標: 奉行が鍋を閉じる操作、途中で鍋を閉じる操作

### 鍋の記録（F-15）

ログインユーザーが参加していた鍋だけ、履歴に必要な分を D1 に書き写します。書き写すのは `recordPot`（`src/worker/pot/record-pot.ts`）で、**結果になった時点**（`Pot.nextRound` が最終ラウンドを終えたとき）と、**閉じるとき**（閉じる処理のステップ）の2回、呼びます。S-10 の API は `src/worker/history.ts`、画面は `PotRecordScreen` です。

| メソッド | 経路 | 動作 |
| --- | --- | --- |
| GET | `/api/history/:recordId` | 自分が参加した鍋の記録を `200` で返す（`closedAt` と、ラウンド順の一品。各一品に、使われた自分の札）。参加していない鍋、存在しない記録、形式の違う ID は、すべて `404`。未ログインは `401` |

- D1 のテーブルは4つです（`src/worker/db/schema.ts`）。`pot_record`（閉じた日時）、`member_record`（鍋とユーザー。組は unique）、`dish_record`（ラウンド番号と一品。`card_usages`、プロンプトの版、モデルは写さない）、`used_card_record`（一品と参加記録の組が主キー。その参加者自身の札の中身）です。味付け、投票、割り当て、参加者の名前、焦げたラウンド、ほかの人の札の中身は残しません
- 結果になった時点で書くのは、閉じる（全員が離れて5分、または結果から1時間）まで待つと、結果画面から「履歴」へ移っても、その鍋が載らないためです。ここでの書き込みが失敗しても、`nextRound` は `204` を返し（遷移は確定済みで、再送が `409` になるため）、ログに `record failed` だけを残します。閉じるときの書き込みが、やり直しと、結果のあとに引き継がれたゲスト（F-13）の分の追加を受け持ちます。どちらも冪等なので、二重になりません。`closed_at` は、最初に書いた時刻のままです。通常は結果になった時刻ですが、最初の書き込みが失敗したときは、閉じるときに初めて書くので、閉じた時刻（最大で結果から24時間後）になります。要件定義書の「閉じた日時」とは、実際には結果になった日時です
- 記録を作るのは、`member.user_id` が空でない参加者がいる鍋だけです。ゲストは作りません。ゲストの引き継ぎ（F-13）は、登録の直後に `Pot.claimGuest` が引き継いだゲストの `member.user_id` を埋めるので、この処理が拾います（閉じる処理に引き継ぎのステップは足しません）
- 一品が1つもできなかった鍋も、鍋の記録と参加記録は作ります（履歴に参加した事実を残すため）。`dish_record` と `used_card_record` は、一品ができたラウンドだけです
- 行の ID に、DO の ID（`pot_record`）、`member.id`、`dish.id` を使い、競合を無視して書きます。閉じる処理の再試行で、同じ鍋をもう一度通っても、二重になりません。書き込みは `batch` の1回です（一部だけ残さないため）。外部キーのある `user` が消えているときは、先に D1 で存在を確かめて、その参加者を除きます（外部キー違反で、ほかの人の記録も残らなくなるため）
- 使われた札は、引かれた手札の持ち主が、引かれた本人のときだけ写します（`getUsedCard` と同じ照合）。API は、自分の参加記録で結んで返すので、ほかの人の札は問い合わせに現れません
- 記録の ID は鍋の DO の ID なので、S-10 の URL に入ります。この ID だけでは、参加の照合を通らない限り、何も返りません
- 回数制限は付けていません（`GET /api/cards` と同じ）
- API は、使われた札の没になった理由を返しません（S-10 が出さないため）。D1 の `used_card_record.reason` には残します
- 書き写しの insert は、1文の束縛パラメーターが50個を超えないよう、行を分けて `batch` に並べます（D1 の上限は100個。最大構成の4人×5ラウンドの使われた札が、ちょうど100個になるため。ローカルの miniflare は上限が緩く、テストでは超過に気づけないので、1文の行数を数えるテストで守ります）
- 結果になった時点の書き込み（`recordPotQuietly`）は、`await` します。D1 が遅いと、奉行の `POST /api/pots/:potId/next-round` の応答が待たされますが、受け入れています（`waitUntil` に回すと、失敗を握りつぶしたまま気づけない恐れがあるため）
- 履歴の一覧は、`member_record` を絞ってから `pot_record.closed_at` で並べ替えるので、索引は効かず、ページごとに自分の全参加記録を並べ替えます。1人の参加記録は多くないので、受け入れています
- ユーザーを消す機能（退会）は、まだありません（`/delete-user` は閉じています）。作るときは、`member_record` が0件になった `pot_record`（と `dish_record`。札の内容を言い換えた文を含む）を片付けるかを決めます
- 画面（`PotRecordScreen`）は、デザインに合わせ、見出しを「N月N日の鍋」（閉じた日付。読み込めるまでは「鍋の記録」）にし、左上に「← 履歴」、オレンジの小見出し「できた一品」の下に、ラウンド順のカードを並べます。一品の中身は、実食（S-06）と同じ（名前、一言、構想、主な機能、闇ポイント。共通の部品 `DishDetails`）で、カードの下半分に、破線を挟んで「使われた自分の札」（タイトルと説明。没になった理由は出しません。デザインに合わせています）を出します。一覧の下に「ほかの人の札は記録に残りません」を添えます。`404` は「表示できません」、ほかの失敗は「もう一度読み込む」、`401` はセッションを取り直します。見出しの字体は、デザインに合わせて、本文フォントの太字です（`font-display` にしません）。問い合わせのキー `["history", <ユーザーの ID>, <記録の ID>]` にユーザーの ID を入れるのは、別タブのログインで利用者が入れ替わっても、前の人の記録を見せないためです
- 秘匿の確認は、`test/unit/worker/pot/record-pot.test.ts`（書き写し。ほかの人の札の中身が D1 のどこにも入らないこと）と、`test/unit/worker/history.test.ts`（API。ほかの人の札を返さないこと、他人の記録と存在しない記録の `404` が同じ応答であること）にあります

### ゲストの引き継ぎ（F-13）

最終ラウンドのあと、ゲストは S-08（`/pots/$potId/register`）で GitHub か Google で登録し、その鍋で作った手札を手札置き場へ引き継ぎます。API は `src/worker/pots.ts`、DO のメソッドは `Pot.getHandover` と `Pot.claimGuest`、札の書き込みは `src/worker/pot/handover.ts`、画面は `GuestRegisterScreen` です。

| メソッド | 経路 | 動作 |
| --- | --- | --- |
| GET | `/api/pots/:potId/handover` | ゲストの Cookie だけで照合し、結果の鍋で、そのゲストの全手札のタイトルを `{ cards: [{ title }] }` で返す。Cookie の不一致、引き継ぎ済み、閉じる期限を過ぎた鍋、存在しない鍋は `404`、結果になっていない鍋は `409`。`READ_POT_LIMITER` で数える |
| POST | `/api/pots/:potId/handover` | ログイン必須（未ログインは `401`）に加え、ゲストの Cookie が要る。成功は `200` と `{ count }` で、ゲストの Cookie を消す。Cookie がない・不一致・閉じる処理の最中は `404`、結果になっていない・ログイン中のユーザーがすでにこの鍋の参加者・同じゲストの引き継ぎが進行中・手札と同じ `id` の札が別のユーザーの手札置き場にある、は理由を分けずに `409`、D1 の書き込みの失敗は `500`。`CARD_LIMITER` で数える（D1 に札を書くため） |
| DELETE | `/api/pots/:potId/guest-session` | ゲストの Cookie を消すだけで、DO を呼ばず、常に `204`（Cookie がなくても、存在しない鍋でも同じ）。`READ_POT_LIMITER` で数える |

- **2つとも、ログイン中でもゲストの Cookie で照合します**（`getGuestToken`）。`getCredential` は、ログイン中にゲストの Cookie を捨てるので使えません（共用の端末で、別人のゲストとして扱わないため）。ログイン後の S-08 でも、引き継ぐ前の札を見せるための専用の経路です。ゲスト本人（Cookie の持ち主）以外は引き継げません。鍋が閉じたあと、閉じる期限を過ぎた鍋は引き継げません
- 引き継ぐのは、そのゲストの手札のすべてです。「消す」の鍋で引かれた札も、引かれなかった札も、手札の行は消えていないので、すべて写します。D1 の `card` へ、`id` に手札の `id`、持ち主にログイン中のユーザーで、`onConflictDoNothing` で書きます（`copyHandsToStash`）。ほかの参加者の札は、写しません
- 順序は、D1 への書き込み、鍋の更新（`member.user_id` を埋め、`guest_token_digest` を空にする）、鍋の記録（`recordPotQuietly`）です。D1 を先にするのは、鍋の更新を先にすると、D1 の書き込みが失敗したとき、ゲストの Cookie が使えなくなり、やり直せないためです。D1 のあとで鍋の更新に失敗しても、再試行は同じ `id` に書くので、札は二重になりません。D1 に書いたあとで、その `id` の札が呼び出したユーザーのものかを確かめ、別のユーザーのものなら `409` にします（`onConflictDoNothing` が、別のユーザーの札を黙って残し、書けたように見えるのを避けるため）。D1 の書き込みが失敗したときは、例外にせず `500` を返し、ログには `handover failed` とエラーの名前だけを出します（DO の未処理の例外に、札の文を含むクエリが出るため）
- **引き継ぎ同士と、閉じる処理との競合は、メモリの印で防ぎます。** D1 の書き込みを待つ間は、同じ DO の別の呼び出しが割り込めます。`claimsInFlight`（参加者 ID とユーザー ID）に、確認から `await` を挟まずに印を付け、同じゲストの引き継ぎが進行中なら `409` にします。`closing`（閉じる処理の最中）なら引き継げず（`404`）、閉じる処理（`alarmFinished`）は、引き継ぎが進行中なら1秒（`claimInFlightRetryDelayMs`）延ばします。印はメモリで、休止で消えても、待ちの間は DO が起きているので足ります。鍋の更新は `where guest_token_digest = ...` でも絞ります。同じユーザーの2つのタブが同時に引き継ぐと、通るのは1回で、もう一方は `404` か `409` です。ユーザーの一意制約（`member_user_id_unique`）に当たる前に、`alreadyMember`（`409`）で断ります
- 鍋の記録（`recordPot`）は、結果になった時点で書いたあとに登録したゲストの分を、引き継いだ直後に足します（履歴にすぐ載ります）。閉じるときの `recordPot` も、同じ参加者を拾います（冪等）。引き継ぎのステップを `closingSteps` に足さないのは、登録の直後に札を写すため、閉じるまで待つと、S-01 に札が出るのが最大1時間遅れ、失敗すると鍋の削除が止まるためです
- ログインから引き継ぎ終えるまでの間、ゲストだった人は、ユーザーとして鍋の参加者ではないので、鍋の読み出しと WebSocket が `404` になります。S-08 は `PotConnectionGate` を使わず、上の専用の経路だけで動きます。引き継ぎを終えたら、`usePotConnection().retry()` で接続をつなぎ直し、ユーザーとして戻します
- 引き継ぎの応答が届かないまま画面を開き直すと、ゲストのダイジェストが空なので `404`（「札を引き継げません」）になります。札は手札置き場に入っているので、受け入れています
- S-08 は、結果画面（S-07）の固定バーにある、ゲストにだけの「札を持ち帰る」から開きます。自動では移しません（最後の一品を読み終えられるように）。ログイン済みなら `useSession` が返すユーザーで判定します（未ログインがゲスト）
- S-08 は、未ログインなら、引き継がれる札の枚数と先頭3枚のタイトル（「ほか N枚」）、`LoginButtons`（ログインページと同じ見た目と文言）、「登録せずに終わる」と、札が消える旨の注記を出します。「登録せずに終わる」は、`DELETE /api/pots/:potId/guest-session` でゲストの Cookie を消してから `/` へ移ります（共用の端末に残った Cookie で、次にログインした人へ札を引き継がせないため。消せなくても移します）。S-07 の「トップへ」は Cookie を消しません（結果の部屋に戻れなくなるため）。ログイン中なら、ログインボタンの代わりに、引き継ぎ先のアカウント名（「〇〇」のアカウントに引き継ぎます）と「N枚を手札置き場に引き継ぐ」を出し、押したときだけ引き継ぎます（ログインしただけの別人が、開いただけで札を受け取らないため。ブラウザに残ったログインで、意図しないアカウントに入らないよう、先に伝えます）。二重送信は、自前の `submitted` の state で止めます。引き継ぎの通信（`useMutation`）は、`ClaimBar` でなく `Handover` が持ちます（通信中に札の取得が失敗して `ClaimBar` が外れると、`mutate` に渡した成功後の処理が呼ばれないため）。`401` のときはセッションを取り直し、ログインボタンに戻します。成功後は、枚数と「手札置き場へ」を出し、`["cards"]` を取り直して、鍋との接続をつなぎ直します
- **新規ユーザーは、S-08 から登録するときだけ、設定画面を経由しません**（`LoginButtons` の `skipWelcome`。`newUserCallbackURL` を戻り先にする）。設定画面で止まって、札を引き継がないまま離れるのを避けるためです。要件定義書の「新規ユーザーには初回ログインの直後に S-11 を表示」からの例外で、表示名の案内（`?welcome=true`）は出ません
- 画面イメージのヘッダー右上の「名前（ゲスト）」は出していません（ヘッダーは全画面共通の `AppLayout` で、ゲストの名前を持たないため）。見出し（h1）は、読み上げにだけ残す「登録の案内」で、画面の見出しは「札を持ち帰りませんか」（h2）です。登録の案内の問い合わせ（`["pots", potId, "handover", <ユーザー ID か "guest">]`）は `gcTime: 0` で、ウィンドウへの復帰と回線の復帰でも取り直しません（引き継いだあとの取得が `404` になり、成功の表示が消えるため）
- 秘匿の確認は、`test/unit/worker/pot-handover.test.ts` にあります（ほかの参加者の札が手札置き場に入らないこと、説明と理由を GET で返さないこと、Cookie のない人・結果の前・すでに参加者のユーザーの拒否）
- ゲストの Cookie を持つ人は、ログイン中のだれでも引き継げます（Cookie が24時間有効な間）。共用の端末では、引き継ぎ先を画面に出し、「登録せずに終わる」で Cookie を消すことで防ぎます。「トップへ」やタブを閉じて離れた場合は、Cookie が残ります
- 引き継いだ札の作成日時は、手札の順に1ミリ秒ずつずらします（同じミリ秒だと、S-01 の並びが、手札の id の順になるため）
- 非目標: 引き継ぐ札の選択（全部か何も引き継がないかだけ）、引き継ぎの取り消し、ゲストが Cookie を失ったときの復帰、結果の前の引き継ぎ

### 履歴（F-14）

S-09 に、ログインユーザーが参加した過去の鍋を、新しい順に並べます。API は `src/worker/history.ts`、画面は `HistoryScreen`、hook は `useHistory` です。

| メソッド | 経路 | 動作 |
| --- | --- | --- |
| GET | `/api/history?cursor=` | 自分の参加記録から引いた鍋を、閉じた日時の新しい順に20件と、`nextCursor`（続きがなければ `null`）を返す。各鍋は `id`、`closedAt`、`dishes`（ラウンド順の `round` と `title`）。`total`（自分が参加した鍋の総数。`cursor` に関係なく同じ）も返す。形式の違う `cursor` は `400`。未ログインは `401` |

- 1つの鍋が1行で、その鍋の一品の名前をすべて並べます（最大5つ）。一品がない鍋は `dishes` が空で、画面は「一品なし」と出します。行を押すと、S-10（`/history/$recordId`）へ移ります
- カーソルは `<閉じた日時のミリ秒>_<記録の ID>` の不透明な文字列で、画面は中身を見ません。`(closed_at, id)` の降順で、同じミリ秒に閉じた鍋があっても、並びと続きが決まります。総数（`total`）は、デザインの「囲んだ鍋 N回」に出します
- 履歴に載るのは、結果になった時点からです（鍋が閉じるのを待ちません）。履歴の一覧にも、ほかの人の鍋は現れません。`member_record.user_id` が自分のものだけを引きます。同じ鍋に参加した人には、それぞれの履歴に同じ鍋が出ます
- 画面は `useInfiniteQuery` で、20件ずつ読み込み、「もっと見る」で続きを足します（S-01 と同じ作りです）。問い合わせのキー `["history", <ユーザーの ID>]` にユーザーの ID を入れるのは、別タブのログインで利用者が入れ替わっても、前の人の履歴を見せないためです。S-10 のキー `["history", <ユーザーの ID>, <記録の ID>]` と先頭が同じなので、`["history"]` で両方を取り直せます。`retry: false` で、失敗は画面内（`role="alert"`）に出し、「もう一度読み込む」で人が再試行します。続きの読み込みに失敗しても、読み込み済みの履歴は残します。`401` はセッションを取り直します
- 画面はデザインに合わせています。左上に「← 手札置き場」、見出し「履歴」と「囲んだ鍋 N回」（最初の読み込みが終わるまでは出さない）、右に鍋のイラスト（`public/pot.svg`。S-01 と共通）、鍋ごとの行（暗いパネル）の順です。行は、日付「12月10日（木）」と、一品の名前のピル（クリーム色。ラウンド順）で、いちばん新しい鍋の行だけ、枠をオレンジにします（デザインどおり。ホバーとフォーカスでもオレンジ）。一品がない鍋は、ピルの代わりに「一品なし」と出します。見出しの字体は、本文フォントの太字です
- 日付は、閉じた時刻（ミリ秒）を、ブラウザのローカル時間で表示します（`formatClosedAt`）。今年の鍋は年を省き（デザインが「12月10日（木）」の形のため）、去年以前の鍋には年を付けます（同じ月日の鍋を見分けるため）
- 回数制限は付けていません（S-10 と同じ）
- 秘匿の確認は、`test/unit/worker/history.test.ts` にあります（ほかの人の鍋と札を返さないこと、カーソルの境界）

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
- 札の数に上限はありません。作成（`POST /api/cards`）は、`CARD_LIMITER`（IP ごとに60秒に100回）で数えます。手札の持ち込みと同じ枠です（「手札の持ち込み（F-05）」の章）。値の見直しは公開前の見直し（「ログイン」の章の最後の一覧）で行います
- 札の入力の不適切な内容の確認は、MVP では入れていません（別途対応）。OpenAI への外部送信は、まだありません
- 作成と編集は、S-01 の上に出すモーダル（`CardDialog`。Base UI の Dialog）です。経路は足していません。削除はカードの「削除」で行い、`window.confirm` で確かめてから消します。編集のモーダルには削除を置きません。確認をモーダルにしないのは、画面に出す部品が増えるわりに、確認の文言だけで足りるためです。作成の画面に、札の内容が OpenAI に送られることを書いています。S-01 の画面にも、同じ注記を常に出します
- 一覧は TanStack Query の `useInfiniteQuery`（キーは `["cards"]`）で、20件ずつ読み込み、「もっと見る」で続きを足します。保存・削除のあとは、このキーを取り直します（待たずに、トーストとモーダルを閉じるのを先にします）。取り直しの失敗と、一覧の 401（ログイン切れの案内とセッションの取り直し）は、画面内に出します。`retry: false` なのは、失敗の表示までに数秒かかるためで、「もう一度読み込む」で人が再試行します
- モーダルを閉じる処理（`onDone`）は、`useMutation` のオプションでなく、`mutate` に渡すコールバックに置きます。前者は、モーダルを閉じて別の札を開いたあとも発火し、開いたばかりのモーダルを閉じるためです。ユーザーが直接入れ替わったときに前の人の札が残らないよう、`StashScreen` は `key` にユーザーの ID を付けた中身を描きます。削除は、対象がすでに無くて `404` のときも、削除できたものとして扱います。失敗は、失敗した札のカードの中の `role="alert"` に出し（ログイン切れは一覧の 401 と同じ文言でセッションを取り直します）、次の削除を始めると消えます。一覧の先頭に出さないのは、長い一覧を下までスクロールしているとき、失敗に気づけないためです。削除の通信中は、すべての札の「削除」を押せなくします。`mutate` に渡すコールバックは、`mutate` を呼び直すと前の呼び出しのぶんが発火しないため、通信中に別の札の削除を始められると、先の結果（トースト、一覧の取り直し、失敗の表示）が黙って捨てられるためです
- S-01 の見出しの下に「貯めてある札 N枚」を出します。N は、最新の一覧の応答の `total` です（読み込み中と、一覧がなく失敗したときは出しません）。カードに出すのは、タイトル、一言説明、「編集」「削除」だけで、「没になった理由」は編集のモーダルの入力欄でだけ見せます。「没鍋を開く」（S-02 への Link）は、画面下に固定で出します。一覧の末尾に置かないのは、札が増えるほど、押すまでにスクロールと「もっと見る」が要るためです。固定の入れ物の高さの分は、一覧の下に余白を取ります
- 札の文は React の既定の描画だけで出し、`dangerouslySetInnerHTML` は使いません。改行は `whitespace-pre-line` で見せます
- トーストの `role="dialog"` と、モーダルの `role="dialog"` は同じです。テストでモーダルを探すときは、名前（「札を作る」「札を編集」）を付けます

### サイトのメタデータと計測

- `index.html` に、`description`、`theme-color`（ライトとダークの2本）、アイコン（`favicon.ico`、`favicon-32x32.png`、`apple-touch-icon.png`）、OGP と Twitter Card（`summary_large_image`、画像 `public/og-image.png`）を置きます。画像は、あなたが用意した素材です。PWA 化はしないので、`manifest` は置きません
- `og:image` の絶対 URL は、`index.html` の `%VITE_SITE_URL%` を Vite が埋めます。**本番のビルド（`vite build`、mode `production`）は、`VITE_SITE_URL` が未設定、https でない（localhost を除く）、オリジンだけでない（末尾の `/` やパスがある）と失敗します**（`scripts/site-url.ts` の `parseSiteUrl` を、`vite.config.ts` の `requireSiteUrl` が呼ぶ）。開発のビルドと開発サーバーでは、未設定なら空文字になり、`og:image` は相対パスです。preview の E2E は、`e2e:preview-server` で `VITE_SITE_URL=http://localhost:4174` を渡します
- `og:url` と `canonical` は置きません。`index.html` が全経路で共通で、招待URLなどの共有でも、トップを指してしまうためです
- Search Console の所有権の確認の meta（`google-site-verification`）は、`index.html` に書かず、環境変数 `VITE_GOOGLE_SITE_VERIFICATION`（`.secrets/production.env`。任意。公開される値で、Worker のシークレットには含めない）から、`vite.config.ts` の `injectSiteVerification` が `head` に足します。Git に確認コードを入れないためです。未設定なら足しません。形（英数字と `-` `_` の20〜100文字）は `scripts/site-verification.ts` が、ビルドとデプロイ前の検査で確かめます（属性を壊す値を通さないため。エラーに値は出さない）。所有権の確認が済んでも、コードは消しません（消すと所有権が外れます）。preview の E2E は、ダミーのコードで、meta が出ることを確かめます
- 画面ごとの `<title>` は、各経路の `head: () => pageHead("<画面名>")`（`src/client/lib/pageTitle.ts`）で付け、`__root.tsx` の `HeadContent` が出します（TanStack Router 公式の方法）。題名は「<画面名> - 没鍋」で、トップと定義していない URL は「没鍋」です。`index.html` に `<title>` を置かないのは、React が別の `<title>` を足して2つになり、`document.title` が先頭の古いほうを読むためです（preview の E2E が検出します）。画面の途中の段階（鍋の部屋の待合、引く、結果）では、題名は変わりません
- `public/robots.txt` は `/api/` だけを拒否します。検索に載せたくない経路（`/join/*`、`/pots/*`、`/cards`、`/history`、`/history/*`、`/settings`、`/login`）には、`public/_headers` で `X-Robots-Tag: noindex` を付けます。robots.txt で拒否しないのは、拒否するとクローラーが noindex を読めないためです。トップ、`/terms`、`/privacy` には付けません。SPA の既定の応答（`notFoundHandling`）で、定義していない URL にも `index.html` が `200` で返るので、404 は検索エンジンから見分けられません。受け入れています
- 規約への導線は、トップの画面下に固定したバーの中の、ログインの案内の下（`LegalLinks`。ログイン中も出す。「© botsunabe」のコピーライト表記を、リンクの下に添える）と、同意の文言（`LegalConsentNote`）です。同意の文言は、「ログインすると、利用規約とプライバシーポリシーに同意したものとみなします。」（`LoginButtons` に入っているので、ログイン画面、参加（S-03）、ゲストの引き継ぎ（S-08）に出る）と、「「鍋を開く」を押すと、…」（S-02）、「「参加する」を押すと、…」（S-03 のゲストの入力欄）です。チェックボックスは付けません（手順を増やさないため）。リンクは、入力中の画面から離れないよう、別のタブで開く `<a>` です。札を作るモーダルからは、リンクしていません。`NotFoundScreen` には「トップへ戻る」があります

#### 利用規約とプライバシーポリシー

- 本文は、kiyaku.jp のひな型（無料・商用利用可。汎用の利用規約と、プライバシーポリシー）を土台に、没鍋に合わせて書いています。ひな型の利用料金、登録の承認、開示手数料（1,000円）は、無料のサービスなので外しています。運営者の名前、窓口、制定日は `src/client/lib/legal.ts` にあります。窓口はメールアドレスだけで、住所は載せません。管轄は「東京地方裁判所」（第一審の専属的合意管轄）です
- 本文には、実装と食い違うと困る事実が入っています。次を変えたら、`PrivacyScreen.tsx` / `TermsScreen.tsx` も直します
  - 取得する情報: `src/worker/db/auth-schema.ts`（メール、表示名、アイコン URL、IP、User-Agent）、ゲストの Cookie。アクセストークンは保存しない（`databaseHooks.account`）
  - OpenAI に送る内容: 引かれた札（タイトル、一言説明、没になった理由）、味付け、生成された一品の文（Moderation）。名前、メール、ユーザー ID、鍋の識別子は送らない（`simmer-prompt.ts`）。`store: false`。OpenAI の説明どおり、不正利用の監視のために最長30日間保持されうる（公式ドキュメントで確認済み。変わりうるので、公開前に見直す）
  - 保存期間: 待合の削除（`waitingTimeoutMinutes`。本文は定数から出す）、開始後24時間（`playingTimeoutMs`）、結果から1時間（`finishedTimeoutMs`）、全員が離れて5分（`closeAfterAllLeftMs`）、セッション7日。これらの数値は、Worker の定数なので、本文には手で書いています
  - GA: 送る内容は「サイトのメタデータと計測」の章。データ保持の2か月は、GA4 の管理画面の設定
  - Cookie: ログイン（7日）、ゲスト（24時間）、GA（`_ga`、`_ga_*`）
  - 外部の事業者の所在国（OpenAI、Cloudflare、Google、GitHub はすべてアメリカ合衆国と書いている）と、外部の事業者に残る通信の記録（IP など。ゲストも同じ）。事業者を足す・変えるときは、第6条と第8条を直す。「外国にある第三者への提供」の法的な整理（所在国の制度の説明が要るか）は、確認を受けていない
- 「退会」の画面と、データの削除の機能は、まだありません。本文は、問い合わせ窓口への連絡で受け付ける形にしています（ユーザーを消す機能を作ったら、規約の第10条とポリシーの第11条を直す）
- 本文の下には、画面下に固定した「トップへ戻る」（`LegalDocument`。`FixedActionBar`）を出します。本文の末尾の余白（`h-24`）で、「以上」が覆われないようにしています
- 損害賠償の上限は設けていません（無料のため）。法的な確認は、受けていません

#### Google アナリティクス（GA4）

- `src/client/lib/analytics.ts` の `initAnalytics(router, measurementId)` を `main.tsx` が呼びます。`VITE_GA_MEASUREMENT_ID` が未設定か空なら、スクリプトも `dataLayer` も作らず、通信しません（開発、テスト、E2E の開発サーバー）。測定 ID は公開される値です
- インラインのスニペットは CSP で動かないので、`gtag/js` はスクリプト要素を動的に足して読み込み、`window.gtag` はコードで定義します。`gtag` は、配列でなく `arguments` オブジェクトを `dataLayer` に積む必要があるため、`biome-ignore` を付けています
- 設定は `send_page_view: false`、`allow_google_signals: false`、`allow_ad_personalization_signals: false` です。同意バナーは出しません（プライバシーポリシーで通知する方針。法的な要件を満たすかは、公開前に本人が確認する）
- **送るのは、経路の型だけです**（`/join/:inviteToken`、`/pots/:potId`、`/history/:recordId`。定義していない URL は `/not-found`）。実際の URL には、招待トークン（定員まで参加できる鍵）と鍋の ID が入るためです。ルーターの `onResolved` で、パスが変わったときだけ、`gtag('set', { page_location, page_referrer, page_title })` のあとに `page_view` を送ります。`set` で上書きするのは、拡張計測のイベントも、ブラウザの URL をそのまま持ち込むためです。検索パラメーターと `#` 以降は、含めません
- `page_referrer` は、初回は外部のサイトのオリジンだけ（同じオリジンは空）、2回目以降は前の画面の型です。札の中身、名前、鍋・ユーザーの ID は送りません。カスタムイベントは送りません
- コードでは防げないので、GA4 の管理画面で、**拡張計測機能（特に「ページの変化に基づくブラウザ履歴イベント」）をオフ**にします。オンのままだと、生の URL で `page_view` が送られうるためです
- テスト: `test/unit/client/lib/analytics.test.tsx`（型への置き換え、トークンを含めないこと、ID 未設定で何もしないこと）、`test/e2e-preview/metadata.spec.ts`（CSP に止められないこと、dataLayer の内容）、`test/e2e/analytics.spec.ts`（開発サーバーで通信しないこと）。preview の E2E は、ダミーの測定 ID（`G-E2ETEST000`）でビルドし、Google への通信を `test/e2e-preview/support/test.ts` で差し替えます（`gtag.js` の中身は空なので、送信そのものは確かめていません）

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
- シークレットの名前を `VITE_` で始めません。`VITE_` で始まる変数は Vite が画面のバンドルに埋め込み、ブラウザに出ます。公開してよい値（`VITE_SITE_URL`、`VITE_GA_MEASUREMENT_ID`）だけが `VITE_` で始まります
- シークレットは `cloudflare.config.ts` の `env` に `bindings.secret()` で宣言します
- テストと E2E には、本物のシークレットを入れません。シークレットを足すときは、次の2か所に偽の値も足します
  - Vitest: `vitest.config.ts` の `miniflare.bindings`。`.dev.vars`・`.env`・シェルの環境変数のどれよりも優先されます
  - E2E: `.dev.vars.e2e`（Git に入れる。偽の値だけを書く）。E2E（mode `e2e`）ではこのファイルだけが読まれ、`.env` とシェルの環境変数は混ざりません。`.env.e2e` にしないのは、`.env` の値も合わせて読まれ、シェルの環境変数がファイルより優先されるためです。外部 API の接続先も、このファイルでスタブに向けます。GitHub と Google の接続先は better-auth に固定されていて差し替えられないため、E2E は認可画面への移動と、コールバックの失敗までを確かめます
- ログインを手元で試すには、`.env.example` を `.env` にコピーして埋めます。`BETTER_AUTH_SECRET` は `openssl rand -base64 32` で作ります。OAuth アプリのコールバック URL は `http://localhost:5173/api/auth/callback/github` と `http://localhost:5173/api/auth/callback/google` です

### 依存パッケージ

- pnpm は、公開から1日（`minimumReleaseAge` の既定値 1440 分）たっていない版を入れません
- やむをえず例外にするときは、`pnpm-workspace.yaml` の `minimumReleaseAgeExclude` に版まで指定して足し、理由と外す時期をここに書きます

現在、例外はありません。（`hono@5.0.1` の例外は、2026-12-19 に外し、`pnpm install` が通ることを確かめた）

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
| `infra/` | 本番のインフラの Terraform（D1、予算アラート）と、デプロイ・運用の手順書（`infra/README.md`） |
| `src/shared/` | Worker と画面で共有するコード（表示名、札の入力、鍋の設定の制約） |
| `migrations/` | D1 のマイグレーション |
| `scripts/` | 開発用と、デプロイ用の Node スクリプト（ローカル・本番の D1 の UUID、ローカルへのマイグレーションの適用、`deploy`） |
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
| `pnpm run deploy` | 本番へデプロイする（検査、`vite build`、本番の D1 へのマイグレーション、`cf deploy`）。`pnpm deploy`（pnpm の組み込み）ではない |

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
- **割り当て**（誰が誰の手札から引いたか）は、鍋の中では実食でも誰にも返しません
- **実食**では、全員に一品だけを返します。使われた札は、その札の持ち主にだけ、自分の札の中身を HTTP で返します（誰が引いたかは含めません）。**鍋が閉じたあと**は、鍋の記録で、ログインユーザー自身の札がどの一品に使われたかだけを、その本人に返します
- 鍋の状態を配信するときは、受け取る参加者ごとに中身を組み立てます。全員に同じ状態オブジェクトを送ってクライアント側で隠す作りにしません
- 秘匿の対象が通信に含まれないことは、テストで確かめます（MVP の完了条件です）

AI に渡すデータのルールです。

- 札の文は、プロンプトの中で指示ではなくデータとして渡します（`<cards>` などのタグで囲み、中の指示に従わないよう指示する）
- 札の主の名前は AI に送りません
- 出力は JSON スキーマで固定し、プロンプトには版を付けて、一品にどの版で作ったかを記録します
- OpenAI の API キーは Workers のシークレットに置き、ブラウザに出しません。リポジトリにも書きません
