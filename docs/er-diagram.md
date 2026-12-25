# ER図

> Claude Docs「没ネタ闇鍋アプリ 要件定義書」の「ER図」タブを Mermaid で書き起こしたものです（2026-12-24 時点）。正本は [Claude Docs](https://claude.ai/artifact/DfDsgeJXaMtDqB1i9zA9JF) です。

鍋の中のデータは鍋ごとに閉じ、閉じるときに記録だけがD1に残ります。

```mermaid
erDiagram
  %% D1：ログインのデータ
  account["アカウント（D1）"] {
    id id
    id user_id FK "ユーザーID → ユーザー"
    string provider "ログイン方式"
    string provider_account_id "外部アカウントID"
    string oauth_tokens "OAuthのトークン（保存しない。常に空）"
  }
  session["セッション（D1）"] {
    id id
    id user_id FK "ユーザーID → ユーザー"
    string token "セッショントークン"
    datetime expires_at "有効期限"
    string ip_address "IPアドレス（空を許す）"
    string user_agent "User-Agent（空を許す）"
  }
  verification["認証の一時データ（D1）"] {
    id id
    string identifier "識別子"
    string value "値"
    datetime expires_at "有効期限"
  }

  %% D1：アカウントに残るデータ
  user["ユーザー（D1）"] {
    id id
    string display_name "表示名"
    string email "メールアドレス"
    bool email_verified "メールの確認状況"
    string image_url "アイコン画像のURL（空を許す）"
  }
  card["札（D1）"] {
    id id
    id owner_id FK "持ち主ID → ユーザー"
    string title "タイトル"
    string description "一言説明"
    string reason "没になった理由"
  }

  %% 鍋ごとの Durable Object：鍋の中のデータ
  pot["鍋（DO）"] {
    id id
    string invite_token "招待トークン"
    int player_count "人数"
    int round_count "ラウンド数"
    int hand_size "持ち込み枚数"
    string drawn_card_policy "引かれた札の扱い"
    string status "進行状態"
  }
  member["参加者（DO）"] {
    id id
    id pot_id FK "鍋ID → 鍋"
    id user_id FK "ユーザーID → ユーザー（空を許す）"
    string nickname "ニックネーム"
    int seat "席順"
    bool is_host "奉行かどうか"
    string guest_token_digest "ゲストトークンのダイジェスト（空を許す）"
  }
  hand_card["手札（DO）"] {
    id id
    id member_id FK "参加者ID → 参加者"
    id source_card_id FK "元の札ID → 札（空を許す）"
    string title "タイトル"
    string description "一言説明"
    string reason "没になった理由"
  }
  round["ラウンド（DO）"] {
    id id
    id pot_id FK "鍋ID → 鍋"
    int number "番号"
    string seasoning "味付け（空を許す）"
    string status "状態"
  }
  seasoning_vote["味付けの票（DO）"] {
    id round_id PK, FK "ラウンドID → ラウンド"
    id member_id PK, FK "参加者ID → 参加者"
    string seasoning "投票した味付け"
  }
  assignment["割り当て（DO）"] {
    id id
    id round_id FK "ラウンドID → ラウンド"
    id drawer_id FK "引く人ID → 参加者"
    id drawee_id FK "引かれる人ID → 参加者"
    id drawn_hand_card_id FK "引いた手札ID → 手札（空を許す）"
  }
  draw_slot["引く位置（DO）"] {
    id assignment_id PK, FK "割り当てID → 割り当て"
    int position PK "位置"
    id hand_card_id FK "手札ID → 手札"
  }
  dish["一品（DO）"] {
    id id
    id round_id FK "ラウンドID → ラウンド"
    json result "生成結果"
    string prompt_version "プロンプトの版"
    string model "使ったモデル"
  }

  %% D1：鍋が閉じるときに書き写す履歴用の記録
  member_record["参加記録（D1）"] {
    id id
    id pot_record_id FK "鍋の記録ID → 鍋の記録"
    id user_id FK "ユーザーID → ユーザー"
  }
  pot_record["鍋の記録（D1）"] {
    id id
    datetime closed_at "閉じた日時"
  }
  dish_record["一品の記録（D1）"] {
    id id
    id pot_record_id FK "鍋の記録ID → 鍋の記録"
    int round_number "ラウンド番号"
    json result "生成結果（札ごとの使い方は除く）"
  }
  used_card_record["使われた札の記録（D1）"] {
    id dish_record_id PK, FK "一品の記録ID → 一品の記録"
    id member_record_id PK, FK "参加記録ID → 参加記録"
    string title "タイトル"
    string description "一言説明"
    string reason "没になった理由"
  }

  user ||--|{ account : "1 : 1..*"
  user ||--o{ session : "1 : 0..*"
  user ||..o{ member : "1 : 0..*"
  member }|--|| pot : "2〜4 : 1"
  user ||--o{ card : "1 : 0..*"
  card |o..o{ hand_card : "0..1 : 0..*"
  member ||--o{ hand_card : "1 : 0..*"
  pot ||--|{ round : "1 : 1〜5"
  round ||--|{ assignment : "1 : 2〜4"
  round ||--o| dish : "1 : 0..1"
  round ||--o{ seasoning_vote : "1 : 0〜4"
  member ||--o{ seasoning_vote : "1 : 0〜5"
  hand_card ||--o{ assignment : "1 : 0..*"
  member ||--o{ assignment : "引く人・引かれる人"
  assignment ||--o{ draw_slot : "1 : 0..*"
  hand_card ||--o{ draw_slot : "1 : 0..*"
  user ||--o{ member_record : "1 : 0..*"
  member_record }|--|| pot_record : "1〜4 : 1"
  pot_record ||--o{ dish_record : "1 : 0〜5"
  member_record ||--o{ used_card_record : "1 : 0〜5"
  dish_record ||--|{ used_card_record : "1 : 1〜4"
```

- 属性の英語名は、この図を Mermaid で描くために付けた仮の名前です。元の図には日本語名しかありません
- 線の横のラベルは元の図の多重度です。Mermaid の記号は「0か1」「1」「0以上」「1以上」しか表せないので、範囲はラベルで補っています
- 「参加者 — 割り当て」（引く人・引かれる人）には、元の図に多重度がありません
- 点線は保存先（D1と鍋のDurable Object）をまたぐ参照で、外部キー制約はかかりません

「→」は参照先、「空を許す」は空を許す項目です。手札は持ち込んだ時点の札の中身を写して持つため、元の札が後で編集・削除されても鍋の中は変わりません。ゲストが作った札は元の札を持たない手札として鍋の中にだけあり、鍋が閉じる前にアカウントを作るとD1の札へ写されます。手札がどのラウンドで引かれたかは割り当てからたどり、現在のラウンドは持たずに数えます。履歴用の記録には、完成した一品と、各ログインユーザー自身の札がどの一品に使われたかだけを残します。各データの説明は、[要件定義書](requirements.md)の「データモデル」にあります。
