-- デザインマンホール投稿 879931e9（豊田市のガンダムマンホール）の写真を右へ 90° 回したものに差し替える（2026-12-30）
--
-- 写真が横向き（蓋の文字が左の縁に縦に並ぶ向き）で保存されていた。デザインマンホール投稿には
-- k11 の pokefuta-rotate（scoring.apply_photo_rotation は photo の表だけ）が効かないので、同じ手順を1枚だけ手で行う:
--   1. k11 で rotate_photos.py の render() を使い、元写真を時計回りに 90° 回した JPEG（EXIF なし）と、
--      長辺 400 の WebP（写真館の投稿と同じ縮小版）を作った
--   2. R2 に**新しいキー**で置いた（同じキーで上書きしない。immutable の1年キャッシュと、戻せるようにするため）
--        photos/design/original/2026/12/be6f5e4c-f847-4b6f-8200-88eace880bfb.jpg
--        photos/design/small/2026/12/be6f5e4c-f847-4b6f-8200-88eace880bfb.webp（deriveDesignSmallKey の命名）
--   3. この UPDATE で storage_key・幅と高さ・file_size を差し替える
-- 元のオブジェクト（photos/design/original/2026/12/34e19e1a-…jpg と small の .webp）は消さずに残す。
--
-- 効くところ: 写真館の /api/design-manholes/<id>/photo（詳細・一覧・OGP）、図鑑の作品ガイド（同じ URL を読む）。
-- 写真の URL は投稿の id で変わらないので、CDN のキャッシュ（写真の応答）が切れるまでは前の向きが出ることがある。
-- exif（撮影時の情報）は元写真のものをそのまま残す。
--
-- 今のキーが差し替え前のときだけ書き換える（先に直っていたら何もしない）。対象の無い DB でも何もしない。
--
-- ロールバック:
--   UPDATE public.design_manhole
--   SET storage_key = 'photos/design/original/2026/12/34e19e1a-98f9-44cc-bbe5-3fc4ac8deaeb.jpg',
--       width = 1945, height = 1459, file_size = 2051690
--   WHERE id = '879931e9-7413-4a87-90e6-c6ec3dff64d2';

UPDATE public.design_manhole
SET storage_key = 'photos/design/original/2026/12/be6f5e4c-f847-4b6f-8200-88eace880bfb.jpg',
    width = 1459,
    height = 1945,
    file_size = 1481534
WHERE id = '879931e9-7413-4a87-90e6-c6ec3dff64d2'
  AND storage_key = 'photos/design/original/2026/12/34e19e1a-98f9-44cc-bbe5-3fc4ac8deaeb.jpg';
