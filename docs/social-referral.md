# 投稿後の共有と共有リンク経由の流入

写真館の外部共有だけに UTM を付ける。図鑑との往来では既存のリンカーと from=data を使う。
公開設定はアップロード API の visit_is_public を正とする。既存の訪問への追加ではフォームの希望値と異なることがある。
非公開、公開不明、写真 ID なしは共有対象外。まとめて投稿でも共有するのは選択した1枚。

## GA4 の探索

イベントスコープのカスタムディメンションとして surface、share_campaign、share_channel を確認し、不足分を登録する。
通常投稿は upload_complete、まとめて投稿は bulk_upload_complete。その他の許可値は src/lib/analytics/social-referral.ts で管理する。

| イベント | 集計単位 |
| --- | --- |
| p_share_offer | 投稿完了後、旅カードの初回プレビュー成功時（share_campaign=trip_card）。写真単体の共有は展開後の初回読み込み時に別計測。比較時はキャンペーンを分ける |
| p_share_x / p_share_line / p_share_click | 操作回数。送信完了ではない。p_copy_link はコピー成功の内訳なので加算しない |
| p_share_referral | 対象パスと許可したUTMが一致するページでドキュメントごとに1回。再読み込みを含むので人数にはユーザー指標を使う |

- 提示から操作への移行率は同じ surface の提示後に操作のあるセッション数を提示セッション数で割る。
- 通常投稿100件あたりの共有経由新規ユーザーは初回セッションに p_share_referral（share_campaign=upload_complete）がある新規ユーザー数 × 100 ÷ p_photo_upload_complete（submission_kind=character、is_public=true）の件数。is_public と submission_kind の登録も確認する。
- まとめて投稿は別集計。写真枚数と完了画面数を混ぜない。再試行で完了画面が再表示される場合がある。
- x / line は medium=social、native / copy は共有先不明のため medium=share として分ける。転送・自己クリックも含み、媒体や投稿者の本人確認はできない。
- 公開前後28日間の既存共有イベント、Organic Social、新規ユーザー、公開投稿、口コミを比較する。新設イベントは公開後のみ評価する。
- 本番で通常・まとめて各1回、写真の公開設定、X・LINEのプレビュー、着地後の page_view と p_share_referral、内部リンクの p_data_referral を確認する。
