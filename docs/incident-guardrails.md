# 失敗から作るガードレール（継続更新）

この文書はポケふた写真館の既知の事故を、**失敗 → 禁止する状態 → 自動検査 → リリース確認** に変換するための索引。具体的な仕様の正本は `CLAUDE.md`、`AGENTS.md` と各検査スクリプト。新たな事故では、修正だけでなく再発防止テストを追加し、この表を更新する。

| 過去の失敗・根拠 | 禁止する状態・不変条件 | 現在の防御／追加で確認すべきこと |
|---|---|---|
| 認証CookieがCloudFront共有キャッシュに載り、他人のログイン状態・別人名義投稿（2026-09 #275、11月 #512） | **Cookieを読み書きするレスポンスを共有キャッシュしない**。公開応答は `createAnonClient()`、認証応答は `private, no-store`。ミドルウェア対象ページは動的にする | `tools/check-session-shared-cache.js`（type-check内）。認証・Cookie・cache・middleware・CDN変更PRでは、未ログイン/ログイン済みの両方で `Cache-Control` / `Set-Cookie` と別セッション間の分離を本番相当環境で確認。**静的検査だけで完全保証としない** |
| コードだけデプロイしDB migration未適用、投稿失敗（2026-08-09） | スキーマとアプリを一致させ、未適用migrationを残したまま「完了」としない | `npm run db:drift`。本番適用は独立手順で、適用後に列・RLS・PostgREST認識と実経路を検証 |
| 権限のない列を `select=*` で読み、42501（photo.exif / manhole_comment） | 列単位GRANTのテーブルでは必要列だけ選択する。テーブルGRANTを残して列REVOKEだけで隠したつもりにならない | `tools/check-photo-select-star.js` / `tools/check-manhole-comment-user-id.js` と `verify:photo-visibility` / `verify:comment-guardrails` |
| SECURITY DEFINER関数の `search_path` とPUBLIC権限による権限昇格リスク（#274） | `REVOKE EXECUTE FROM PUBLIC`、必要ロールだけGRANT、`pg_temp` を最後にするか全オブジェクト修飾 | `verify:photo-scorer` / `verify:photo-rotation`、専用ロールの権限監査 |
| GA4の標準 `search` を半径フィルタに流用、分析汚染 | 標準イベントは本来の意味でのみ使用。投稿ファネルの分母・終端・失敗を二重計上しない | `tools/check-ga4-contract.js`。計測追加時は台帳と両投稿フローを更新 |
| マンホール全件をAPIで毎回SSR生成しAmplify料金増加（2026年8〜9月） | 大きな一覧をPVごとにDB/SSRから再構築しない | `fetchAllManholes()` と静的スナップショットを優先。Supabase Free枠維持をAmplify最適化より優先し、負荷移転は比較して判断 |
| ドキュメントだけのPRで不要なAmplifyビルド | アプリに届かない変更でCDを走らせない | `AGENTS.md` の対象ファイル条件に従いPRタイトル末尾に `[skip-cd]` |
| 本番・ローカルのDB/R2宛先混同 | 書き込み前に両サービスの宛先を独立確認。検証目的の本番書き込み権限を増設しない | `tools/check-supabase-target.js` と `CLAUDE.md` の本番操作規約 |

## 変更時のレビューゲート

1. **影響範囲**: 認証/キャッシュ、DB/RLS/migration、計測、費用、投稿ファネルのどれに触れるか明記。
2. **再発防止**: 関連する既存検査を実行。既存検査で捕まらない事故は、可能なら失敗する回帰テストを先に追加。できない場合は理由と手動確認をPRに残す。
3. **本番相当確認**: 特に認証/共有キャッシュ変更は、異なる2セッションを使ったレスポンス分離・ヘッダー確認を要求。資格情報や個人データをログ・公開PRに載せない。
4. **コスト**: Supabaseの読み取り回数、行数、JOIN、転送量、キャッシュ頻度を比較。推測は推測と明示し、高負荷な本番検証は承認なく行わない。
5. **リリース判定**: migration適用や外部設定が残れば「コードマージ済み」と「本番完了」を区別。確認不能なら未検証と記す。

## 継続改善

- 新しいインシデントには発生日、再現条件、影響、根本原因、修正PR、**防止する自動検査**、本番検証結果を記録する。
- 既存の検査があることと、CIが最新コミットで通過したことは別。後者は各PRで確認する。
- この文書は過去の記録から抽出したガードレールであり、全履歴を網羅した監査報告ではない。
