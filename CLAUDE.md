# pokefuta — 作業ルール

## 事故由来のガードレール

過去の失敗から作った禁止状態・回帰テスト・リリース確認は [`docs/incident-guardrails.md`](docs/incident-guardrails.md) を参照。認証/Cookie/共有キャッシュ変更では、静的チェックだけで済ませず、本番相当環境で異なるセッション間の分離とレスポンスヘッダーを確認する。検証できない場合は未検証とPRに明記する。

## Supabase Free プラン維持（Codex / Claude Code 共通・非機能要件）

**最優先のコスト制約は Supabase Free プランの維持と Supabase 側の負荷削減。** AWS Amplify のコスト削減も重要だが、両者が競合するときは原則として Supabase のDB負荷・転送量・無料枠消費を抑える案を優先する。ただし Amplify に極端な費用や障害リスクを移す案は採用せず、両方の推定コストとトレードオフを提示して運営者に確認する。機能追加やUX改善でも費用・性能への影響を評価せずにDB負荷を増やさない。無料枠超過が見込まれる変更は、実装前に代替案と推定影響を提示し、運営者の判断を仰ぐ。

- 新規・変更する読み取りについて、呼び出し頻度（PV・操作あたり）、クエリ回数、スキャン対象、JOIN、返却行数・列数、転送量、キャッシュTTLと失効時の集中をレビューする。全件取得・無制限ページング・N+1を安易に導入しない。
- 書き込み、ストレージ、画像配信、Realtime、Auth、Edge Functions なども無料枠への影響を確認する。Supabase以外のAmplify/R2等への負荷移転も無条件に正当化しない。
- DB側集計やRPCへの移行は自動的な最適化ではない。インデックス、RLS、実行計画、呼び出し頻度を踏まえて現行方式と比較する。小規模データでは既存実装とキャッシュを維持する選択も許容する。
- 性能変更PRには「現状の呼び出し・データ量」「変更後の想定」「キャッシュ」「検証方法」「ロールバック」を簡潔に記載する。実測がない場合は推定と明示し、性能改善を断定しない。
- 本番DBへの `EXPLAIN ANALYZE` や負荷試験は読み取りでも実クエリを実行する。無断で高負荷検証を行わず、まずコード・インデックス定義・統計など安全な手段で評価する。資格情報・個人データは公開PRに載せない。

## DB操作（本番とローカルの境界）

本番 DB はコードのデプロイと連動していない。**スキーマの適用は独立した手作業**。
つまりコードとスキーマはズレる方向にしか事故らない。

- `supabase/migrations/` にファイルを足した作業は、**本番へ適用するまで完了ではない**
- 適用後は列・トリガ・RLS・CHECK を実際に問い合わせて確認する。push の成功だけを根拠にしない
- `npm run db:drift` でローカルのファイルと本番の適用済み版を照合する。
  未適用と、逆に本番だけにある版（ダッシュボードから直接 DDL を打った痕跡）の両方を検出する
- ダッシュボードから直接 DDL を打ったら、マイグレーションファイルに落として版を合わせる

DDL 後は PostgREST がスキーマを認識しているかも確かめる。新しい列を select して
`PGRST204` が返るならキャッシュが古い（`42501` は権限の話で、認識はできている）。

背景: 2026-08-09、コードだけ先に本番へ出てマイグレーションが未適用のまま放置され、
`design_manhole` への INSERT が存在しない列を指して失敗し続けた。API 層が PostgREST の
エラーを汎用文言に丸めるため、**本番画面からもログからも原因が見えなかった**。
（詳細は `src/lib/design-manhole-submission-status.ts` とコミット `49dfd90`）

## 書き込みの宛先を確認する

書き込み（INSERT / UPDATE / DELETE / アップロード / DDL）の前に、**宛先を表示してから実行する。**

- `.env.local` を `set -a; . ./.env.local` のように丸ごと読み込まない。必要な値だけ取り出す
- **Supabase と R2 は別々に向き先を持つ。** 一方がローカルでも他方がそうとは限らないので、
  書き込みを伴う動作確認の前に両方を確認する
- 本番への書き込み経路はマイグレーションの適用と**アプリ本来の経路**、**用途を限った専用ロール**に限る。
  curl + service role の直叩きはしない。Supabase MCP は read-only なので調査に使ってよい
- 例外は1つだけ: 図鑑（pokefuta-tracker）の Daily Supabase Data Sync が、service role で台帳用の関数 `public_image_*` を呼ぶ
  （公開写真の縮小版を `img.pokefuta.com` の `u/` へ置く・消す。`apps/scraper/sync_public_images.py`、2027-01-01 決定）。ほかの関数・表へ広げない
- **Supabase と R2 をまたぐ定期処理は、その図鑑の日次ジョブに載せる。** 写真館（Amplify）は画面と利用者の操作だけを受け持ち、
  定期処理のための API・合言葉・cron・鍵を足さない（2027-01-01 に固定。`20270101130000_public_image_copy.sql` の冒頭にある `/api/internal/public-images` は使わずに消した）
- 専用ロールは「テーブル権限を渡さず、SECURITY DEFINER 関数の EXECUTE だけ」の形にする。
  関数は PostgREST に出ないスキーマに置き、入力の検査は関数の中でやる。
  今あるのは `photo_scorer`（k11 の自動採点。`scoring.unscored_photos` / `scoring.apply_photo_scores` のみ、`verify:photo-scorer` で検査、
  `20260927100000_photo_scorer_role.sql`。横・逆さの写真を直す `scoring.apply_photo_rotation` も同じロールから呼ぶ、`verify:photo-rotation`、`20261104140000_photo_rotation.sql`）。パスワードは SQL Editor で設定し、
  リポジトリにも `.env.local` にも置かない
- **SECURITY DEFINER 関数は `REVOKE EXECUTE ... FROM PUBLIC` して使うロールに名指しで GRANT し、
  `SET search_path` は `public, pg_temp` のように pg_temp を最後に置く（または `` にして全部修飾する）。**
  `SET search_path = public` だけだと pg_temp が暗黙に先頭になり、直接ログインできるロールが一時ビューで
  関数を乗っ取って所有者の権限でコードを動かせる。anon / authenticated は PostgREST 経由なので一時オブジェクトを
  作れないが、専用ロール（photo_scorer）は作れる（2026-09-27、PR #274 の Codex レビュー）
- **ログインできる専用ロールは、PostgreSQL が PUBLIC に開いているものを全部持つ。**
  なので `scoring.audit_photo_scorer()` が権限を点検し、k11 のジョブは書き込みの前に毎回呼んで
  違反があれば止まる。次のことをすると本番の自動採点が止まる（＝止まったらここを疑う）:
  public に SECURITY DEFINER 関数を足して `REVOKE ... FROM PUBLIC` を書き忘れる、
  `scoring` に関数を足す、pg_net を有効にする（`net` の表が PUBLIC に開き、DB から HTTP を出せる。ローカルの Supabase には入っている）
- **検証のために本番への書き込み手段を新設しない。** トリガや制約の確認は、機能を有効にして
  アプリの実操作で通す方が、余計な権限を作らずに同じことを確かめられる

## 資格情報の置き場所

`.env.local` は**ローカルスタック専用**。先頭で `SUPABASE_ENV=local` を宣言する。

- `SUPABASE_ACCESS_TOKEN` / `SUPABASE_DB_PASSWORD` をここに置かない。どちらも本番に届く。
  Supabase CLI は `~/.supabase/access-token` を読むので複製する必要がない
- ローカルの Supabase キーは `iss: supabase-demo` の固定デモキー。本番キーを置かない
- `npm run type-check` に含まれる `tools/check-supabase-target.js` が上記を検査する

## 公開リポジトリに書かないもの

このリポジトリは公開。PR 本文・コミット・マイグレーション・コードのコメントに次を書かない。
2026-10-11 の点検では、全履歴・PR・Issue に秘密は出ていなかった。この状態を保つ。

- **他ユーザーの名前・表示名・行動・auth UID。** 指すときは公開ID（`photo_id`・visit の id・`public_user_id`・`manhole_id`）
- **本番の資格情報**（service role キー・`SUPABASE_ACCESS_TOKEN`・DB パスワード・R2 の鍵・専用ロールのパスワード）。GitHub Actions の secrets か、各自の手元（上の「資格情報の置き場所」）に置く
- Supabase の anon キー（`NEXT_PUBLIC_SUPABASE_ANON_KEY`）は公開前提の値。守りは RLS とテーブル権限で効かせ、anon キーが漏れても困らない状態を保つ

## 共有キャッシュとセッション

**`Cache-Control: public`（`s-maxage` を含む）を付ける応答では、クッキーを読む Supabase クライアントを作らない。**

- 公開データは `createAnonClient()`（`src/lib/supabase/anon.ts`、クッキーを読まない）で読む
- ログインで出し分けるルートは、認証クッキー付きのリクエストへの応答を `private, no-store` にする（`hasSupabaseAuthCookie()`）
- viewer の有無（認証の結果）でキャッシュ可否を決めない。トークン更新に失敗すると viewer が null のまま削除の Set-Cookie が出る

- **ミドルウェアもクッキーを書く。** `src/middleware.ts` の matcher に入るページは `force-dynamic` にし、
  ミドルウェアの応答は `private, no-store` にする。静的ページには Next が `s-maxage=31536000` を付ける
- CloudFront のキャッシュキーにクッキーは入らない。ログイン中の人が開いた応答が、同じ URL を開いた別人にそのまま返る
- 上の3点は `tools/check-session-shared-cache.js`（type-check）が見張る

**サーバーで本人を扱うときは `verifyUser()` / `getVerifiedUser()`（`src/lib/supabase/verified-user.ts`）を使い、`auth.getSession()` を使わない。**

- `getSession()` の `session.user` はクッキーの中身をそのままで、署名を検証しない。クッキーの user ID を書き換えれば他人として通る
- どちらも `auth.getUser()` で Supabase Auth に確かめる。持ち主の照合・名義・副作用（R2 の削除など）は必ずこの user で行う
- ログイン必須の処理は `verifyUser()`。`unavailable`（Auth の 5xx・通信失敗）なら `authUnavailableResponse()`（503）で止める。
  401 にすると画面がログインし直しへ誘導する（投稿一覧はログイン画面へ飛び、投稿画面は「セッションが切れました」と出す）
- 未ログインでも読める読み取りだけ `getVerifiedUser()`（一時障害も null = 未ログイン扱い）
- `tools/check-server-verified-user.js`（type-check）が、'use client' でないファイルの `getSession()` を落とす（例外はミドルウェアの振り分けだけ）

背景: 2026-09-26、CloudFront（Amplify）がトークン更新の Set-Cookie ごと API 応答を共有キャッシュし、
別の利用者がそのログイン状態を引き継いで投稿が別人名義で保存された（#275 で修正、#276・#278 でデータ修正）。
クッキーに束縛されたクライアント（`createRouteHandlerClient`）は、読み出しのついでにトークンを更新して Set-Cookie を書く。
2026-11-01 ほかにも同じことが起きた。#275 は API だけを直しており、ミドルウェアが Set-Cookie を書く静的ページ
（`/upload`・`/design-manholes/new`）が残っていた（#512 で修正）。

## 検査スクリプト

`npm run type-check` に組み込み済み:

| スクリプト | 内容 |
|---|---|
| `tools/check-public-display-name-source.js` | 表示名の参照元 |
| `tools/check-photo-select-star.js` | photo を `select=*` で読んでいないこと |
| `tools/check-manhole-comment-user-id.js` | manhole_comment を `user_id` 込み／`select=*` で読んでいないこと、一覧が `get_manhole_comments()` 経由であること |
| `tools/check-ga4-contract.js` | GA4 の計測契約 |
| `tools/check-safe-area-env.js` | CSS `env(safe-area-*)` のスペル |
| `tools/check-session-shared-cache.js` | ミドルウェアの matcher のページが動的・ミドルウェアが `private, no-store`・`route.ts` がクッキーを読むクライアントと共有キャッシュを同居させていない（例外は理由付きの許可リスト） |
| `tools/check-supabase-target.js` | `.env.local` への本番資格情報の混入 |

個別に叩くもの:

| スクリプト | 内容 | 前提 |
|---|---|---|
| `npm run db:drift` | マイグレーションのローカル / 本番のズレ | 本番へのリンク。`.github/workflows/db-drift.yml` が PR・main・毎日も回す |
| `npm run verify:design-manhole-trigger` | 近接レビュー強制のトリガと RLS を実際に INSERT して確認 | `supabase start` でローカルスタックが起動 |
| `npm run verify:photo-visibility` | photo の列権限と RLS を実際にロールを切り替えて確認（exif が anon から見えないこと、非公開写真が隠れること、INSERT の RETURNING が権限で落ちないこと） | `supabase start` でローカルスタックが起動 |
| `npm run verify:storage-key-integrity` | photo を利用者の権限で更新できないこと、使用済みの `storage_key` を利用者が登録できないことと置き場所の検査（photo / design_manhole / photo_context_image）、通常の投稿・削除が通ること | `supabase start` でローカルスタックが起動 |
| `npm run verify:public-image-copy` | 公開バケットに置いた縮小版の台帳。非公開・削除・回転で撤去待ちになること、複写中の非公開化、利用者から触れないこと | `supabase start` でローカルスタックが起動 |
| `npm run verify:photo-scorer` | 自動採点ロール photo_scorer の権限の自己点検（`scoring.audit_photo_scorer()`）が違反を返さないこと・わざと作った違反を検出すること、楽観ロック・入力検査。ローカルの pg_net は警告 | `supabase start` でローカルスタックが起動 |
| `npm run verify:photo-rotation` | 写真の向きの差し替え `scoring.apply_photo_rotation` が自動採点の自己点検の許可リストに入り属性の退行を検出すること、photo_scorer だけが呼べること、差し替え・楽観ロック・入力検査・戻し方 | `supabase start` でローカルスタックが起動 |
| `npm run verify:app-user-visibility` | app_user の列権限と RLS を実際にロールを切り替えて確認（anon が1列も読めないこと、他人の行が見えないこと、プロフィール系 RPC が権限で落ちないこと） | `supabase start` でローカルスタックが起動 |
| `npm run verify:comment-guardrails` | 蓋コメントの制約・通報の RLS・公開ID/表示名の条件一致を実際に書き込んで確認 | `supabase start` でローカルスタックが起動 |

**列単位 GRANT のテーブルは `select=*` で読めない。** PostgREST の `*` は全列に展開されるので、
GRANT していない列（`photo.exif` 等）まで要求して **42501** で落ちる。
「権限のある列だけ返す」にはならない。`photo` はこれを `check-photo-select-star.js` で、`manhole_comment` は
`check-manhole-comment-user-id.js` で見張っている（どちらも `tools/lib/select-chains.js` を共有）。

**列を隠すのは「REVOKE を1行足す」ではない。** Postgres の列単位 `REVOKE SELECT (col)` は
列ACLしか削らないので、テーブル単位の `GRANT` が残っていると読めたままになる。
テーブル単位で剥がして、見せてよい列を名指しで GRANT し直すこと（`photo` / `manhole_comment` が
その形）。加えて、そのテーブルを参照する `security_invoker` のビューは呼び出し側の権限で
評価されるので、隠した列を参照していると**ビューごと 42501 になる**
（`manhole_comment_stats` の `count(DISTINCT user_id)` が実際にそうなった）。
SQL 側の `verify:*` は列権限と RLS が正しいことしか見ないので、**アプリが `*` を投げている退行は捕まらない**。

**プロフィールに列を足すときは、先に `verify:app-user-visibility` へ「anon から読めない」ケースを足す。**
`app_user` はテーブル単位の GRANT を持たない設計にしてあるので、列を足しても自動では公開されない。
逆に言うと、公開したい列は名指しで GRANT しない限り出てこない。

`tests/design-manhole-db-policy.test.ts` はマイグレーションSQLを正規表現で照合するだけで、
トリガを実行しない。**オブジェクトが存在することと実行時に正しく動くことは別物**なので、
DB の挙動を変えたら `verify:design-manhole-trigger` の側も更新する。

## 用語

蓋の呼び方は2層。ナビ・タブ・フッターの**ラベル**は「デザインふた」「キャラふた」、
title / h1 / OGP / 本文の**概念名**は「デザインマンホール」「キャラクターマンホール」。
規約は `src/lib/siteNav.ts` の `NavItem` に再掲してある。

蓋を数える単位は「**枚**」（「件」は使わない）。
