# CLAUDE.md

## 概要

「没鍋（ぼつなべ）」は、2〜4人が没ネタの札を持ち寄り、互いの手札から裏向きのまま1枚ずつ引き合い、引かれた札を AI が1つのアプリ案に煮込む Web アプリです。引かれた札の中身は最後まで誰にも明かさず、プレイヤーが目にするのは煮込み上がった案（一品）だけです。

仕様は `docs/` にあります。実装の前に、該当する章を読んでください。

| ファイル | 内容 |
| --- | --- |
| [docs/requirements.md](docs/requirements.md) | 要件定義書の全文（ルール、機能 F-01〜F-19、AI 生成の仕様、画面、データモデル、非機能要件、技術構成） |
| [docs/screen-flow.md](docs/screen-flow.md) | 画面遷移図（S-01〜S-12） |
| [docs/er-diagram.md](docs/er-diagram.md) | ER 図（17種類のデータと保存先） |

`docs/` は Claude Docs の要件定義書の写しです。食い違ったら Claude Docs が正です。

## 実装メモの場所

機能ごとの実装の決まりと理由は、次のファイルに移しています。その階層のファイルを読み書きすると、自動で読み込まれます。画面を作る・直すときも、対応する機能（F-xx）の挙動は Worker 側の章に書いてあるので、あわせて読んでください。

| 章 | 場所 |
| --- | --- |
| ログイン、鍋を開く（F-03）、招待・参加（F-04）、手札の持ち込み（F-05）、鍋の記録（F-15）、ゲストの引き継ぎ（F-13）、履歴（F-14）、手札置き場、DB とマイグレーション、ローカルのシークレット、公開前に見直す項目（ログインの章の末尾） | `src/worker/CLAUDE.md` |
| 鍋の待合（F-06）、開始と割り当て（F-07）、札を引く（F-08）、味付けの投票（F-20）、煮込む（F-09）と実食（F-10）、ラウンド進行と結果（F-12） | `src/worker/pot/CLAUDE.md` |
| 画面（配色、トースト、セキュリティヘッダー）、サイトのメタデータと計測、利用規約、GA4 | `src/client/CLAUDE.md` |
| 本番のインフラとデプロイの詳細 | `infra/CLAUDE.md` |
| テストの層、モック、E2E | `test/CLAUDE.md` |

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

本番は、本番だけの1環境です（ステージングは持ちません）。デプロイは `pnpm run deploy`、D1 と予算アラートは Terraform（`infra/`）で管理します。Worker 本体とシークレットは Terraform に載せません。呼び出しログ（`invocationLogs`）は、招待トークンが URL に残るため、切ったままにします。本番の D1 は `prevent_destroy` で守っています。作り直すと中のデータが全部消えます。

デプロイの手順、シークレットのファイル（`.secrets/`。Git に入れない）、通知、CI、ロールバックの決まりは `infra/CLAUDE.md` にあります。デプロイやインフラを触る前に読んでください。

### シークレットの扱い

- シークレットの名前を `VITE_` で始めません。`VITE_` で始まる変数は Vite が画面のバンドルに埋め込み、ブラウザに出ます。公開してよい値（`VITE_SITE_URL`、`VITE_GA_MEASUREMENT_ID`）だけが `VITE_` で始まります
- ローカルのシークレットは `.env`（Git に入れない）に置きます。本番の値は `.secrets/` に置き、`.env` に混ぜません
- テストと E2E には、本物のシークレットを入れません。足すときの手順は、`src/worker/CLAUDE.md` の「ローカルのシークレット」にあります

### 依存パッケージ

- pnpm は、公開から1日（`minimumReleaseAge` の既定値 1440 分）たっていない版を入れません
- やむをえず例外にするときは、`pnpm-workspace.yaml` の `minimumReleaseAgeExclude` に版まで指定して足し、理由と外す時期をここに書きます

現在、例外はありません。

## 開発コマンド

パッケージマネージャーは pnpm です。Node のバージョンは `.node-version` にあります。コマンドは `package.json` の scripts にあります。次のものは、名前から推測できません。

- `pnpm run deploy` は本番へデプロイする（検査、`vite build`、本番の D1 へのマイグレーション、`cf deploy`）。`pnpm deploy`（pnpm の組み込み）ではない
- `pnpm run test:e2e` は、`test:e2e:dev`（開発サーバー、ポート 5174。E2E 専用の DB `.cloudflare/state-e2e` を毎回作り直してマイグレーションを当てる）と `test:e2e:preview`（`--mode e2e` で build し、preview、ポート 4174 で実行する。`playwright.preview.config.ts`）を続けて実行する。引数を渡すときは、下の2つを直接使う
- `pnpm run typecheck` は、`Env` の型を生成してから、Worker（本番とテストを別々に）・画面・設定ファイルを型チェックする
- `pnpm run db:generate` でスキーマから D1 と鍋のマイグレーションを生成し、`pnpm run db:migrate:local` で開発用のローカル D1 に当てる

クローンした直後は、`pnpm install` のあとに `pnpm exec playwright install chromium` で E2E 用のブラウザを入れます。

変更を終えたら、`typecheck`、`lint`、`test` がすべて通ることを確かめます。

## テスト方針

層（Worker、画面、E2E、preview の E2E）ごとのツール、置き場所、モックの方針は `test/CLAUDE.md` にあります。テストを書く・直す前に読んでください。

- テストは実装と分けて `test/` に置きます
- `src/` のコードでは、テスト用のエイリアス（`@/`、`@test/`）を使いません。`vite.config.ts` に定義していないので、開発サーバーで読み込みに失敗します（`typecheck` と build は通るため、気づきにくい）
- 秘匿性のルール（下の章）は、Worker のテストで確かめます。WebSocket で各参加者に届いたメッセージに、手札の中身や未公開の割り当てが含まれないことを検証します
- Worker のテストから外部への通信（OpenAI など）は、本物の外部へ届かせません。MSW で差し替えます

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
