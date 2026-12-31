-- 高千穂（184）のポケふたの manhole.location を、移設先に合わせる（2026-12-31）
--
-- 公式ページ（local.pokemon.jp/manhole/desc/184/）に「2026年12月25日に移設が完了」とあり、
-- 場所が 三田井1099-1（高千穂がまだせ市場）から 三田井1296-5 に変わった。公式の地図リンクの座標は
-- 32.708370, 131.300445 で、旧い場所から西へ約510m。図鑑（pokefuta-tracker）は 12/26 の日次更新
-- （#1032）で新しい座標を取り込み済み。写真館の manhole.location だけが旧い場所のまま残っている。
-- 既存の投稿の撮影位置（visit.shot_location、2023-01〜2026-12-01 撮影）は旧い場所に集まっているが、
-- 移設前の記録なのでそのまま残す。
--
-- 効くところ（20261229170000_fix_manhole_location_182.sql と同じ）:
--   - 投稿時のサーバ側の距離チェック（/api/image-upload の 50m／近くの候補から選んだときの 300m）
--     移設先で撮った写真が通るようになる。移設前に旧い場所で撮った位置情報つきの写真は、蓋の詳細ページ
--     から投稿すれば 300m 超として位置情報を外して受け付ける（upload/page.tsx の judgeByGps）。
--     蓋に移設前の位置を持たせる例外は作らない（PR #577 で検討して見送り）
--   - 図鑑の docs/api/manholes.json（毎朝 export_app_snapshot.py がここから作る）を読む画面
--   - デザインマンホール投稿の「50m 以内にポケふたがあるか」の確認
-- 住所（address）は変えない（前例 #544・#564 と同じく位置だけ直す）。
--
-- 今の座標が移設前の値のときだけ書き換える（誰かが先に直していたら何もしない）。
--
-- ロールバック:
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(131.305889 32.707748)') WHERE id = 184;

UPDATE public.manhole AS m
SET location = extensions.ST_GeogFromText(v.new_point)
FROM (VALUES
  (184, 'SRID=4326;POINT(131.300445 32.70837)', 32.707748::float8, 131.305889::float8)
) AS v(id, new_point, old_lat, old_lng)
WHERE m.id = v.id
  AND abs(extensions.ST_Y(m.location::extensions.geometry) - v.old_lat) < 1e-6
  AND abs(extensions.ST_X(m.location::extensions.geometry) - v.old_lng) < 1e-6;
