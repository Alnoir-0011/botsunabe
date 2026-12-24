# CLAUDE.md（src/client/）

ルートの `CLAUDE.md` から、画面（配色、トースト、セキュリティヘッダー、サイトのメタデータ、規約、GA4）の章を移したものです。章の場所は、ルートの「実装メモの場所」にあります。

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
