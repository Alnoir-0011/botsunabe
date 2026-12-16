# 画面遷移図

> Claude Docs「没ネタ闇鍋アプリ 要件定義書」の「画面遷移図」タブを Mermaid で書き起こしたものです（2026-12-12 時点）。正本は [Claude Docs](https://claude.ai/artifact/DfDsgeJXaMtDqB1i9zA9JF) です。

鍋の部屋はS-04からS-07へ一方向に進み、履歴はS-01から開きます。

```mermaid
flowchart TD
  startApp(("アプリを開く"))
  startInvite(("招待URLを開く"))

  s01["S-01 手札置き場<br>ログインして札を貯める"]
  s09["S-09 履歴<br>参加した鍋の一覧"]
  s10["S-10 鍋の記録<br>一品と割り当て"]
  s02["S-02 没鍋を開く<br>奉行：人数とラウンド数<br>未ログインでも可（ゲスト）"]
  s03["S-03 参加<br>招待URL・ゲスト可"]
  s12["S-12 ログイン<br>GitHub・Google を選ぶ"]
  login["ログイン（外部）<br>GitHub・Google"]
  s11["S-11 設定<br>表示名を変える"]
  s04["S-04 待合<br>手札を持ち込む・作る"]
  s05["S-05 札を引く<br>相手の手札から裏で1枚"]
  s06["S-06 煮込み・実食<br>AIが1案にまとめる"]
  s07["S-07 結果<br>全ラウンドの一品"]
  s08["S-08 登録の案内<br>アカウント作成"]
  closed((("鍋が閉じる<br>記録は履歴に残る")))

  startApp -- ログイン済み --> s01
  startApp -- 未ログイン --> s12
  s12 <--> login
  login -- ログイン後、元の画面へ --> s01
  s01 -- 履歴を開く --> s09
  s09 -- 記録を開く --> s10
  s01 -- 没鍋を開く --> s02
  startApp -- 没鍋を開く（未ログインでも可） --> s02
  s02 -- 作成して入る --> s04
  startInvite --> s03
  s03 <--> login
  login -- 初回ログイン --> s11
  s01 -- ヘッダーの名前 --> s11
  s11 -- 手札置き場へ --> s01
  s03 -- 参加する --> s04
  s04 -- 奉行が出汁を選んで開始 --> s05
  s05 -- 全員が引き終わる --> s06
  s06 -- 次のラウンドへ（奉行） --> s05
  s06 -- 焦げたら煮込み直し（1回） --> s06
  s06 -- 最終ラウンドの後 --> s07
  s07 --> closed
  s07 -- ゲストのみ --> s08
  s08 -- 登録すると札を引き継ぐ --> s01

  classDef external stroke-dasharray: 4 4
  classDef main stroke-width: 2px
  class login external
  class s05 main
```

奉行の操作で次の段階に進むと、全員の画面が同時に切り替わります。S-08はゲストにだけ表示されます。各画面の要素は、[要件定義書](requirements.md)の「画面一覧と画面遷移」にあります。

「各画面の構成」（スマートフォン縦画面のワイヤー図）は移していません。Claude Docs の「画面遷移図」タブを参照してください。
