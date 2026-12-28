# CLAUDE.md（infra/）

ルートの `CLAUDE.md` から、本番のインフラとデプロイの章を移したものです。章の場所は、ルートの「実装メモの場所」にあります。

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
- 一品の本文の変換（`pnpm run db:convert-dish-contents`。#57）は、`pnpm run deploy` に含まれず、デプロイのあとに手動で実行します（手順は `infra/README.md`）
- シークレットのファイルは `.secrets/` に置きます。`.env` は開発用のもので、本番の値を混ぜません。`cf deploy --secrets-file` は、渡したファイルの全部のキーをシークレットとしてアップロードするので、`pnpm run deploy` は、Worker のシークレット7つだけを書いた一時ファイル（JSON）を渡します。`VITE_SITE_URL` と `PRODUCTION_D1_ID` は、ビルドと設定だけに使います
- ログは Workers Logs で、呼び出しログ（`invocationLogs`）は切っています。呼び出しログはリクエストの URL を記録するため、経路に入る招待トークン（`/api/invites/<トークン>`）が残るためです。エラーと、アプリが出すログ（エラーの名前と Drizzle のクエリだけ）は残ります。デプロイしたあと、呼び出しログが切れているかを本番で確かめます
- 通知は、予算アラート（Terraform の `billing_budget_alert`）と、支出アラート（`cf billing spend-policies`。Workers と Durable Objects）をメールで受けます。宛先は、Git に入れない `infra/terraform.tfvars` と、シェルの変数に置きます。Durable Objects の支出上限は 10 ドル、アラートは 5 ドルです。Workers には上限を付けません（上限に達すると API 全体が止まるため）。Worker のエラー率の通知（`workers_observability_alert`）は、絞り込み条件を確かめてから足します
- CI は `.github/workflows/ci.yml` で、PR と main への push で `typecheck`、`lint`、`test`、E2E（dev と preview）、Terraform の `fmt` と `validate` を動かします。デプロイと `terraform apply` は、Cloudflare のトークンを GitHub に置かないよう、手元で行います
- 本番の D1 は `prevent_destroy` で守っています。作り直すと中のデータが全部消えます。ロールバックは、Worker は前の版へ、D1 は Time Travel（30日）です（手順は `infra/README.md`）
