# 没鍋（ぼつなべ）

公開 URL: [https://botsunabe.alnoir-apps.workers.dev/](https://botsunabe.alnoir-apps.workers.dev/)

## サービス概要

2〜4人が没ネタの札を持ち寄り、互いの手札から裏向きのまま1枚ずつ引き合い、引かれた札を AI が1つの案に煮込む Web アプリです。

誰の札を引くかはランダムに割り当てられます。引かれた札の中身は持ち主以外の誰にも明かされず、プレイヤーが目にするのは煮込み上がった案（一品）だけです。一人では捨てるだけだった没ネタを他人の没ネタと混ぜて、ハッカソンやクソアプリ Advent Calendar のネタ決めを、一晩の遊びにします。

### 遊びの流れ

1. 奉行（鍋を開いた人）が人数、ラウンド数、持ち込み枚数を決め、招待URLを配る
2. 参加者が待合で手札をそろえる。ログインユーザーは手札置き場から選び、ゲストはその場で札を書く
3. 奉行が開始すると、各プレイヤーに、自分以外の1人がランダムに割り当てられる
4. 割り当てられた相手の手札から、裏向きの札を1枚引く
5. 全員が引き終わったら、全員で味付け（6種類）に投票する
6. 引かれた札と味付けを AI に渡して、一品を煮込む
7. 実食で、一品を全員に公開する。使われた札は、持ち主にだけ見せる
8. 4〜7をラウンド数だけ繰り返し、最後に全ラウンドの一品を並べる

## ターゲットユーザー

- プログラミングスクールの受講生・卒業生、ハッカソンやゲームジャムのチーム、もくもく会・勉強会の参加者など、2〜4人でネタを出し合う開発者・クリエイター

## 機能紹介

| 手札置き場 | 没鍋を開く | 待合 |
| - | - | - |
|<img width="300" alt="01-手札置き場" src="https://github.com/user-attachments/assets/fed24e80-564e-4e14-a418-22e67b5fa8d3" />|<img width="300" alt="02-没鍋を開く" src="https://github.com/user-attachments/assets/467ab54d-6eff-4a55-b300-1f613c43b242" />|<img width="300" alt="03-待合" src="https://github.com/user-attachments/assets/7cd9f5fe-37ce-4bc9-a342-1eab4d11ef19" />|

| 札を引く | 味付けの投票 | 実食 |
| - | - | - |
|<img width="300" alt="04-札を引く" src="https://github.com/user-attachments/assets/e010697c-6fa3-4217-9094-488914cd3816" />|<img width="300" alt="05-味付けの投票" src="https://github.com/user-attachments/assets/838aa2ce-7fd7-45c4-bbf7-2707887f68bf" />|<img width="300" alt="06-実食" src="https://github.com/user-attachments/assets/a632a7d1-08b2-42ac-a114-5e8d1675b0ac" />|

| 結果 | 札を持ち帰る | 鍋の記録 |
| - | - | - |
|<img width="300" alt="07-結果" src="https://github.com/user-attachments/assets/38dd0132-e875-43d8-8e56-cd11924e143d" />|<img width="300" alt="08-札を持ち帰る" src="https://github.com/user-attachments/assets/d91cff04-5bcd-4d80-b8b5-861bb913ee25" />|<img width="300" alt="09-鍋の記録" src="https://github.com/user-attachments/assets/5924af51-871e-46d5-9c14-d71587116f04" />|

## その他機能

- GitHub と Google でのログイン
- ログインせずにニックネームだけで参加するゲスト。遊び終えたあとに登録すると、その鍋で作った札を手札置き場に引き継げる
- 参加した過去の鍋の履歴と、それぞれの鍋で使われた自分の札の確認
- 表示名の変更

## 工夫した点

- **札の中身を、通信で漏らさない。** 鍋の状態は、受け取る参加者ごとに中身を組み立てて配信します。手札の中身は WebSocket に載せず、持ち主にだけ HTTP で返します。割り当ても、誰にも返しません。通信に含まれないことは、Worker のテストで確かめています
- **AI に渡す札を、指示でなくデータとして扱う。** 札の文をタグで囲んで渡し、生成のあとに、札の原文が一品に写っていないかを確かめます。生成の前後で、OpenAI の Moderation API にも通します
- **進行をすべて鍋の Durable Object の中で行う。** 割り当て、札を引く順序、離脱の判定、煮込みを、1つの鍋につき1つの Durable Object が担当します。割り当てと並び順は、予測できない乱数で決めます
- **費用に上限を持たせる。** 1つの鍋で呼べる生成の回数を制限し、Durable Objects の支出上限と、予算アラートを設定する手順を用意しています

## インフラ構成図

```mermaid
flowchart LR
  browser["ブラウザ<br>React（静的ファイル）"]
  workers["Workers<br>API・ログイン・配信"]
  do["Durable Object<br>鍋1つに1個・進行と秘密"]
  d1["D1<br>ユーザー・札・鍋の記録"]
  openai["OpenAI API<br>煮込み（小型モデル）"]
  browser -- HTTP --> workers
  browser -- WebSocket --> do
  workers -- 鍋へ中継 --> do
  workers --> d1
  do --> d1
  do -- 札と味付けだけ --> openai
  subgraph ops["運用"]
    terraform["Terraform<br>D1・予算アラート"]
    deploy["cf deploy<br>Worker・シークレット"]
    ci["GitHub Actions<br>型・Lint・テスト・E2E"]
  end
  terraform -.-> d1
  deploy -.-> workers
```

## ER 図

17種類のデータと保存先（D1、鍋ごとの Durable Object）は、[ER 図](docs/er-diagram.md)にあります。要件は[要件定義書](docs/requirements.md)にまとめています。

## 使用技術

| 役割 | 使うもの |
| --- | --- |
| 画面 | React、Vite、TanStack Router、TanStack Query、Tailwind CSS、Base UI |
| API | Cloudflare Workers、Hono |
| 鍋の進行・リアルタイム | Durable Objects（SQLite、WebSocket の休止機能、アラーム） |
| データベース | D1（SQLite）、Drizzle ORM |
| ログイン | better-auth（GitHub、Google の OAuth） |
| 入力の検証 | Zod |
| AI | OpenAI API（生成と Moderation） |
| 言語・ツール | TypeScript、pnpm、Biome |
| テスト | Vitest、React Testing Library、MSW、Playwright |
| インフラ | Cloudflare（Workers Paid）、Terraform、GitHub Actions |

## 開発の始め方

Node.js は `.node-version` のバージョン、パッケージマネージャーは pnpm です。

```sh
pnpm install
pnpm exec playwright install chromium   # E2E を動かすときだけ
cp .env.example .env                    # OPENAI_API_KEY などを埋める
pnpm run db:migrate:local
pnpm run dev
```

`.env` の埋め方と、OAuth アプリのコールバック URL は、[src/worker/CLAUDE.md](src/worker/CLAUDE.md) の「ローカルのシークレット」にあります。`BETTER_AUTH_SECRET` は `openssl rand -base64 32` で作ります。

| コマンド | 内容 |
| --- | --- |
| `pnpm run dev` | 開発サーバー（画面と `/api/*` を同じポートで返す） |
| `pnpm run typecheck` | 型チェック |
| `pnpm run lint` | Biome で Lint と書式を確かめる |
| `pnpm run test` | Vitest（Worker と画面） |
| `pnpm run test:e2e` | Playwright の E2E（開発サーバーと preview） |
| `pnpm run build` | 本番ビルド |

本番のインフラとデプロイの手順は、[infra/README.md](infra/README.md) にあります。設計の決定と制約は、[CLAUDE.md](CLAUDE.md) にあります。
