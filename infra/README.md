# 本番のインフラと、デプロイの手順

没鍋の本番は、本番だけの1環境です（ステージングは持ちません）。URL は workers.dev のサブドメイン（`https://botsunabe.<アカウントのサブドメイン>.workers.dev`）です。

## 何を何で管理するか

| 対象 | 管理 | 理由 |
| --- | --- | --- |
| D1、アカウント全体の予算アラート | Terraform（このディレクトリ） | provider にリソースがある |
| Worker 本体、シークレット | `pnpm run deploy`（`cf deploy`） | Vite プラグイン v2 の出力は `cf deploy` で上げる。Terraform の `cloudflare_workers_script` と二重に持つと、中身を取り合う。シークレットを Terraform に載せると、state に平文で残る |
| Workers と Durable Objects の支出上限・アラート | `cf billing spend-policies`（下の手順） | Terraform のリソースが見つかっていない（provider 5.30.0） |
| Workers Logs と Issues | `cloudflare.config.ts` の `observability` | デプロイで反映される |
| OAuth アプリ（GitHub、Google） | 手作業 | Terraform の対象外 |

state はローカルのファイル（`infra/terraform.tfstate`）です。Git に入れません。この PC が壊れると失うので、`terraform.tfstate` を別の場所にも写しておきます。state には通知の宛先のメールアドレスが入ります。

## 初回の手順

### 1. Terraform で D1 と通知を作る

1. Cloudflare の API トークンを作ります。権限は、アカウントの D1（Edit）、Notifications（Edit）、Account Settings（Read）です。provider のドキュメントに書かれた、各リソースの許可権限です。足りないときは、エラーに従って足します。
2. `terraform.tfvars.example` を `terraform.tfvars` にコピーし、アカウント ID と通知先のメールアドレスを書きます（`terraform.tfvars` は Git に入れません）。
3. 次を実行します。`plan` の結果を確かめてから `apply` します。

```sh
cp .secrets/terraform.env.example .secrets/terraform.env   # CLOUDFLARE_API_TOKEN を埋める（Git に入れない）
set -a; . .secrets/terraform.env; set +a
cd infra
terraform init
terraform plan
terraform apply
```

ファイルを使わず、`export CLOUDFLARE_API_TOKEN=<作ったトークン>` でシェルの環境変数に置いても構いません。

4. `terraform output d1_database_id` の値を、手順3のファイルの `PRODUCTION_D1_ID` に写します。D1 の ID は秘密ではありませんが、本番の変数を1か所にそろえるため、Git には入れません。

D1 は `prevent_destroy` を付けています。作り直すと中のデータが全部消えるためです。

### 2. OAuth アプリを本番用に登録する

| 提供元 | コールバック URL |
| --- | --- |
| GitHub | `https://<本番のホスト>/api/auth/callback/github` |
| Google | `https://<本番のホスト>/api/auth/callback/google` |

### 3. 本番の変数のファイルを作る

`.secrets/production.env.example` を `.secrets/production.env`（Git に入れません）にコピーし、次を埋めます。`BETTER_AUTH_URL` と `VITE_SITE_URL` は、同じオリジン（https、末尾の `/` なし）にします。`BETTER_AUTH_SECRET` は `openssl rand -base64 32` で作ります。

```sh
OPENAI_API_KEY=
BETTER_AUTH_SECRET=
BETTER_AUTH_URL=https://botsunabe.<アカウントのサブドメイン>.workers.dev
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
PRODUCTION_D1_ID=<terraform output d1_database_id の値>
VITE_SITE_URL=https://botsunabe.<アカウントのサブドメイン>.workers.dev
VITE_GA_MEASUREMENT_ID=   # 任意。空なら GA を使わない
VITE_GOOGLE_SITE_VERIFICATION=   # 任意。空なら Search Console の meta を出さない
```

`cf deploy --secrets-file` は、渡したファイルの全部のキーを、シークレットとしてアップロードします。そのため `pnpm run deploy` は、このファイルをそのまま渡さず、Worker のシークレットの7つだけを書いた一時ファイル（JSON。自分だけが読める一時ディレクトリに作り、終わったら消す）を渡します。`VITE_SITE_URL` はビルドに、`PRODUCTION_D1_ID` は `cloudflare.config.ts`（D1 の紐付け）と、マイグレーションに渡ります。初回のデプロイでは、この2つもシークレットとしてアップロードされました（Worker は使いません）。消すかは、運用の手順で決めます。

### Google アナリティクス（GA4）を使うとき

GA4 を使うときだけ、次を行います。使わない間は、`VITE_GA_MEASUREMENT_ID` を空にします（画面は、計測のスクリプトを読み込まず、通信もしません）。

1. GA4 で、プロパティとウェブのデータストリームを作り、測定 ID（`G-` で始まる）を控えます。
2. 管理画面で、次を設定します。コードでは防げません。
   - 拡張計測機能の「ページの変化に基づくブラウザ履歴イベント」をオフにします。オンのままだと、招待トークンを含む生の URL で `page_view` が送られうるためです。
   - Google シグナルをオフにします。
   - データ保持を最短（2か月）にします。プライバシーポリシーが2か月と書いています。
3. 測定 ID を `.secrets/production.env` の `VITE_GA_MEASUREMENT_ID` に書き、デプロイします。測定 ID は公開される値で、画面のバンドルに入ります（Worker のシークレットにはなりません）。
4. 本番を開き、GA4 のリアルタイムで、`page_view` が届くことと、経路の型（`/join/:inviteToken` など）だけが記録され、招待トークンや鍋の ID が含まれないことを確かめます。

### Search Console のサイト所有権の確認

Search Console の「HTML タグ」で所有権を確認するときは、表示された `<meta name="google-site-verification" content="…">` の `content` の値だけを、`.secrets/production.env` の `VITE_GOOGLE_SITE_VERIFICATION` に書き、デプロイします。確認コードは公開される値で、画面の HTML に入ります（Worker のシークレットにはなりません）。デプロイしたあと、Search Console の「確認」を押します。確認が済んでも、コードは消さないでください（消すと、所有権が外れます）。

### 4. デプロイする

```sh
cf auth login   # 初回だけ
pnpm run deploy
```

`pnpm run deploy` は、次の順に行います。`pnpm deploy`（pnpm の組み込みのコマンド）ではありません。

1. 変数のファイルを検査する（未設定、`BETTER_AUTH_URL` と `VITE_SITE_URL` の不一致、`PRODUCTION_D1_ID` が UUID でない、のどれかなら、ここで止まる）
2. `vite build --mode production` で、必ず build し直す
3. 本番の D1 にマイグレーションを当てる
4. `cf deploy --prebuilt --mode production --secrets-file <7つのシークレットだけの一時ファイル>`

マイグレーションを先に当てるのは、追加だけの変更なら、前の版のコードが動いたまま済むためです。列の削除や名前の変更は、2回に分けてデプロイします。

デプロイの前に確かめるだけなら、`vite build --mode production` のあとに `cf deploy --prebuilt --mode production --dry-run` を実行します（アップロードしません）。

#### 一品の本文の変換（#57。`contents` への移行が終わるまで）

D1 の一品の記録を `contents` に変換する処理は、マイグレーションではないので、`pnpm run deploy` は実行しません。デプロイのあとに手動で実行します。

```sh
pnpm run db:convert-dish-contents           # 本番の未変換の件数を出す（書き込まない）
pnpm run db:convert-dish-contents --apply   # 変換する
pnpm run db:convert-dish-contents           # 0件を確かめる
```

`contents` だけを読むリリースと、古い3列を消すリリースは、デプロイの前に0件を確かめます。残ったまま出すと、その記録の本文が表示されなくなり、列を消すと元に戻せません。

### 5. 支出の上限とアラートを設定する

通知先は、シェルの変数で渡します（コマンドの履歴以外に、リポジトリへ残さないため）。Durable Objects の上限は、新しい DO への要求、SQL、`setAlarm` を止めます。開いている WebSocket のメッセージは止まりません。保留中のアラームは、7日を超えて保留されると削除されます。

```sh
export NOTIFICATION_EMAIL=<通知先>

cf billing spend-policies create --name 'Durable Objects $10 spending limit' \
  --product-id durable_objects --enabled true --threshold-cents 1000 \
  --action usage_block --notification-email "$NOTIFICATION_EMAIL"

cf billing spend-policies create --name 'Durable Objects $5 email alert' \
  --product-id durable_objects --enabled true --threshold-cents 500 \
  --action notification --notification-email "$NOTIFICATION_EMAIL"

cf billing spend-policies create --name 'Workers $5 email alert' \
  --product-id workers --enabled true --threshold-cents 500 \
  --action notification --notification-email "$NOTIFICATION_EMAIL"
```

Workers には上限（`usage_block`）を付けません。上限に達すると、API 全体が止まるためです。`cf billing spend-policies list` で確かめます。実行前に `--dry-run` で内容を確かめられます。

### 6. デプロイ後に本番で確かめる

- `curl -I http://<本番のホスト>/` が https へリダイレクトされるか。workers.dev では、http のまま 200 が返ることを確かめました。ゲストの Cookie の `Secure` は、リクエストの URL でなく `BETTER_AUTH_URL` で決めているので、http で開いた人の Cookie は、ブラウザが受け取りません（`Secure` のない Cookie が平文で流れるよりよいため）。
- `/api/pots` に `cf-connecting-ip` が付いて届くか。付かないと、全員が1つの枠を共有し、すぐ `429` になります。
- ログインできるか（GitHub と Google の両方）。ログインの失敗は、画面に「ログインできませんでした」と出ます。
- 2人の鍋を、最後まで遊べるか。
- Workers の設定で、呼び出しログが無効になっているか。無効でないと、招待トークンがログの URL に残ります。`cf workers settings` で確かめます（設定名は `--help` で確認します）。

## 運用

### ログとエラーの監視

- ログは Workers Logs です（`cloudflare.config.ts` の `observability`）。呼び出しログは切っています。リクエストの URL に、招待トークンが入るためです。エラーと、アプリが出すログ（エラーの名前と、Drizzle のエラーならクエリだけ）は残ります。
- リアルタイムで見るには `cf observability tail` を使います。
- 例外や 5xx は Workers の Issues（`observability.issues`）で、まとまって見られます。
- 費用は、上の支出アラートと、Terraform の予算アラート（`budget_alert_dollars`。既定は10ドル）のメールで気づきます。OpenAI の利用額は、OpenAI のダッシュボードで確かめます（アプリ側では集計しません）。

### ロールバック

- **Worker:** 前の版へ戻します。`cf workers versions list` で版を確かめ、`cf workers deployments create` で前の版を 100% にします（引数は `--help` で確かめます）。Durable Object のクラスを変えた版をまたぐ戻しは、できません。
- **`contents` を足す前の版（#58 の公開より前）には戻しません。** その版が作る一品は `contents` が空で、今の版に出し直すと本文が表示されません。戻した場合は、最後の鍋が消える（49時間30分）のを待ってから出し直し、`pnpm run db:convert-dish-contents --apply` を実行します。
- **D1:** Time Travel で、30日以内の任意の分に戻せます（Workers Paid）。上書きの操作なので、戻す前に `cf d1 time-travel get-bookmark` で今の位置を控えます（戻しを取り消せます）。

```sh
cf d1 time-travel get-bookmark <D1 の ID>
cf d1 time-travel restore <D1 の ID> --timestamp=<UNIX 秒>
```

- **Terraform:** `prevent_destroy` で、D1 の削除と作り直しを止めています。

## 確認していないこと

- `cf deploy` が、workers.dev の URL を既定で有効にするか（初回のデプロイで確かめる）
- 支出上限や通知の API トークンに必要な権限の正確な名前
- Worker のエラー率を通知する `workers_observability_alert` の絞り込み条件（ログインして `cf alerting available-alerts list` を見てから、`notifications.tf` に足す）
- 同じアカウントの別の Worker が、Rate Limiting の名前空間 `1001`〜`1006` を使っていないか
