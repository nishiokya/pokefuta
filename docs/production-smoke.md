# 本番リリース後の読み取り専用スモークテスト

`.github/workflows/production-smoke.yml` は GitHub Actions 上で Node 24 と `tools/smoke-production.cjs` を使う。**ログイン、POST、DB/R2への書き込み、テストアカウントは使わない。** トップ、ログイン画面、未ログイン時の投稿ページ、デザインマンホール投稿ページを少数のGETで確認する。共有キャッシュ指定のレスポンスに `Set-Cookie` がないこと、認証ミドルウェア対象ページが `private, no-store` であることを確認する。

## 実行タイミング
- **現在有効**: 毎時17分の定期チェック（GitHub Actionsのscheduleは遅延・スキップの可能性あり）と手動 `workflow_dispatch`。本番デプロイ直後を必ず捕捉する保証はない。
- **接続待ち**: `repository_dispatch` の `amplify-production-deployed` を受け付ける。Amplifyの本番デプロイ成功イベントから、EventBridge → 最小権限の中継処理 → GitHub API `POST /repos/{owner}/{repo}/dispatches` に `{"event_type":"amplify-production-deployed"}` を送る設定が必要。**このAWS側の配線・GitHub認証情報の設定は本PRでは行わない。** 失敗したデプロイやPRプレビューから発火させない。
- GitHub Actions失敗はActions上で赤く表示される。メール/チャット通知の配送設定は別途必要。

## 制限と次の段階
- これは稼働監視に近い軽量検査。Cookieがユーザー間で共有されないことの**完全なE2E証明ではない**。認証・キャッシュ変更PRには、別々のログイン済みセッションでの分離検査を別途要求する。
- 本番を定期的に読むため、SupabaseとAmplifyへの少量の読み取りコストが発生する。頻度を上げる前にコストを評価する。
- 失敗時は、HTTPステータスとヘッダーを確認し、必要に応じて手動ロールバックを判断する。自動ロールバックは行わない。
