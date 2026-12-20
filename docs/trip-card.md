# 今回のポケふた旅

「スタンプ帳 → 旅の記録」で公開写真を1〜9枚選ぶ。まとめて投稿の完了画面では、公開できた写真が2枚以上なら撮影日順に最大9枚を仮選択する。送信前に選択を解除・変更できる。リンクの作成とSNSへの送信は別操作。

- POST /api/trips は本人確認後、選んだ写真がすべて本人の公開訪問に属することを再照合する。既存ストレージの trips/v1/{UUID}.json に写真IDの配列と期間の表示可否だけを保存する。新規の環境変数やSQLは不要。写真用のバケットポリシーでこの接頭辞の読み書きが可能か本番で確認する。
- /trips/{UUID} と /trips/{UUID}/card は匿名クライアントで毎回公開状態を確認する。選んだ1枚でも削除・非公開になると全体を表示しない。非公開にした写真を再公開すると同じリンクも再度有効になる。カードだけを停止する場合は運営側で上記JSONを削除する。外部に保存された画像とSNSのプレビューは回収できない。
- 撮影期間は訪問の shot_at を日本時間に換算する。初期値は非表示。写真個別ページは従来どおり撮影日と投稿者情報を表示する。ふた・市町村の数は選択した写真の範囲に限る。
- 横長1200×630をOGPと保存に利用。縦長1080×1350は /card?format=portrait。フォントは年末カードと共通。
- src/lib/trip-areas.json は図鑑の dataset/trip_areas.json の areas から name、slug、manhole_ids（数値化して ids に改名）を抜粋。図鑑のルート変更時に見直す。
- GA4 は p_trip_card_start → p_trip_card_create（surface は trip_diary または bulk_upload_complete）。外部共有と着地は docs/social-referral.md の share_campaign=trip_card で追う。端末内への画像保存はリンク流入とは別。

## 確認

npm run test:trip-activity、npm run test:analytics、npm run type-check、npm run build。
公開後は本人のテスト写真で作成し、未ログイン端末で表示、画像保存、写真の非公開化後の再読み込みを確認する。
