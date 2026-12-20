# 今回のポケふた旅

「スタンプ帳 → 旅の記録」で最新の撮影日の公開写真を最大9枚仮選択し、1〜9枚を選び直せる。まとめて投稿の完了画面では、公開できた写真が2枚以上なら撮影日順に最大9枚を仮選択する。送信前に選択を解除・変更できる。リンクの作成とSNSへの送信は別操作。

- POST /api/trips は本人確認後、選んだ写真がすべて本人の公開訪問に属することを再照合する。既存ストレージの trips/v1/{UUID}.json に写真IDの配列・期間の表示可否・タイトル・テンプレート・向きを保存する。新規の環境変数やSQLは不要。写真用のバケットポリシーでこの接頭辞の読み書きが可能か本番で確認する。
- /trips/{UUID} と /trips/{UUID}/card は匿名クライアントで毎回公開状態を確認する。選んだ1枚でも削除・非公開になると全体を表示しない。非公開にした写真を再公開すると同じリンクも再度有効になる。カードだけを停止する場合は運営側で上記JSONを削除する。外部に保存された画像とSNSのプレビューは回収できない。
- 撮影期間は訪問の shot_at を日本時間に換算する。初期値は非表示。写真個別ページは従来どおり撮影日と投稿者情報を表示する。ふた・市町村の数は選択した写真の範囲に限る。
- 横長1200×630をOGPと保存に利用。縦長1080×1350は /card?format=portrait。縦長を選んだ場合もSNSリンクのプレビューは横長。見出しには DM Serif Display と Patrick Hand を同梱する。
- src/lib/trip-areas.json は図鑑の dataset/trip_areas.json の areas から name、slug、manhole_ids（数値化して ids に改名）を抜粋。図鑑のルート変更時に見直す。
- GA4 は p_trip_card_start → p_trip_card_create（surface は trip_diary または bulk_upload_complete）。外部共有と着地は docs/social-referral.md の share_campaign=trip_card で追う。端末内への画像保存はリンク流入とは別。

## デザインと計測

公開前は POST /api/trips?preview=1 が公開時と同じレンダラーでPNGを返す。本人確認と全写真の検証は共通。公開用JSONは作らない。タイトルは24文字までで空欄なら自動生成。画像の保存だけなら公開リンクは不要。

- 既存のぬいぐるみタグがあれば日記、異なるふたが4枚以上ならコレクション、それ以外は旅行雑誌。まとめて投稿直後はタグ付け前のため枚数で提案する。手動選択は「自動に戻す」まで優先する。
- 旅行雑誌と日記は先頭の最大3枚、コレクションは全写真を使う。公開アルバムはどのデザインでも選択全件を掲載する。
- イベントスコープの trip_template（journal, diary, archive）と card_format（wide, portrait）を登録。p_trip_card_style は手動選択、p_trip_card_preview は画像生成成功、p_trip_card_save は保存操作。実際のダウンロード完了を保証しない。共有の utm_content にはデザイン名だけを渡す。
- テンプレートごとの保存率はプレビュー成功セッションのうち同じデザインを編集画面から保存した割合、共有率は作成セッションのうち同じデザインを共有操作した割合。流入は p_share_referral を trip_template 別に見る。タイトルや写真IDを計測用カスタムパラメータに含めない。

## 確認

npm run test:trip-activity、npm run test:analytics、npm run type-check、npm run build。
公開後は本人のテスト写真で作成し、未ログイン端末で表示、画像保存、写真の非公開化後の再読み込みを確認する。
