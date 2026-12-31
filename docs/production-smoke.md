# 本番読み取り専用スモークテスト

`.github/workflows/production-smoke.yml` が GitHub Actions の Node 24 で `tools/smoke-production.cjs` を実行する。**ログイン、POST、DB/R2への書き込み、テストアカウントは使わない。**

## 実行
- **1日3回**（UTC 00:17 / 08:17 / 16:17、JST 09:17 / 17:17 / 翌01:17）の定期実行。GitHub Actionsのスケジュールは遅延・スキップされる場合がある。
- GitHub Actions画面の `Production read-only smoke` → `Run workflow` から手動実行。
- **Amplifyデプロイ完了との連動はしない。** AWS Lambda、EventBridge、AWS認証情報、GitHubトークン追加は不要。デプロイ直後に確かめたい場合は手動実行する。

## 検査と制限
- トップ、ログイン画面、未ログイン時の投稿ページ、デザインマンホール投稿ページを少数のGETで確認する。共有キャッシュ指定の応答に `Set-Cookie` がないこと、認証ミドルウェア対象ページが `private, no-store` であることを確認する。
- Cookieがユーザー間で共有されないことの**完全なE2E証明ではない**。認証・キャッシュ変更PRには、別々のログイン済みセッションでの分離検査が別途必要。
- 定期GETによるSupabase/Amplifyへの少量の負荷は発生する。失敗時はGitHub Actionsで確認し、必要なら手動でロールバックを判断する。通知配送・自動ロールバックは設定しない。
