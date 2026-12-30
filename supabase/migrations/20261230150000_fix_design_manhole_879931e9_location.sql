-- デザインマンホール投稿 879931e9（豊田市のガンダムマンホール）の位置と題名を直す（2026-12-30）
--
-- 投稿の説明は「ロピア豊田ギャザ店の入り口の前にあった」で、蓋はガンダムマンホールの
-- 公式一覧の GAZAビル南広場付近（図鑑 docs/gmanhole.ndjson の gundam:24、愛知県豊田市喜多町2丁目144番地）。
-- 題名だけ「豊田スタジアム」になっていて、撮影位置も gundam:24 から約39m 離れている。
-- 投稿者の判断で、位置を gundam:24 の座標に、題名を GAZA 南広場のものに揃える。
--
-- 効くところ:
--   - 写真館の /api/design-manholes（一覧・詳細・タグのページ・OGP・sitemap が読む）
--   - 図鑑（pokefuta-tracker）の毎日の取り込み。gundam:24 から 50m 以内になるので自動で紐付く
-- 位置の確認待ちのトリガ（enforce_design_manhole_nearby_review）は INSERT だけなので、この UPDATE では
-- 動かない。新しい位置から一番近い公式ポケふたは約11km 先で、確認待ちになる条件にも当たらない。
-- updated_at はトリガで今の時刻になる。
--
-- 今の値が直す前の値のときだけ書き換える（先に直っていたら何もしない）。対象の無い DB でも何もしない。
--
-- ロールバック:
--   UPDATE public.design_manhole
--   SET latitude = 35.0875583333333, longitude = 137.157166666667,
--       title = '豊田スタジアムのガンダムマンホール'
--   WHERE id = '879931e9-7413-4a87-90e6-c6ec3dff64d2';

UPDATE public.design_manhole
SET latitude = 35.087315,
    longitude = 137.157471,
    title = '豊田市GAZA南広場（ロピア前）のガンダムマンホール'
WHERE id = '879931e9-7413-4a87-90e6-c6ec3dff64d2'
  AND abs(latitude - 35.0875583333333) < 1e-6
  AND abs(longitude - 137.157166666667) < 1e-6
  AND title = '豊田スタジアムのガンダムマンホール';
