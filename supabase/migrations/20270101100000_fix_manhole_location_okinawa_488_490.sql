-- 沖縄の 488 大宜味村・489 東村・490 北大東村のポケふたの manhole.location を、今の公式の座標に合わせる（2027-01-01）
--
-- 3基は 20261110090000_add_manholes_487_500.sql で、その時点の公式（local.pokemon.jp）の座標で入れた。
-- そのあと公式が座標を直しており、図鑑（pokefuta-tracker の apps/scraper/pokefuta.ndjson、日次で公式を取り込む）は
-- 新しい座標になっているが、写真館の manhole.location だけが 11/9 の値のまま残っている。
--   488 大宜味村  旧 26.661031, 128.101938 → 新 26.661075, 128.101897（約6m）
--   489 東村      旧 26.631012, 128.153484 → 新 26.6308,   128.153628（約27m）
--                 ポケモンGO のポケストップの座標も新しい値と同じ
--   490 北大東村  旧 25.944616, 131.327837 → 新 25.943922, 131.327658（約79m）
-- 図鑑の上書き台帳（dataset/pokefuta_coord_overrides.json）に3基の上書きはない。
--
-- 効くところ（20261231100000_fix_manhole_location_184.sql と同じ）:
--   - 投稿時のサーバ側の距離チェック（/api/image-upload の 50m／近くの候補から選んだときの 300m）
--     490 は旧い座標だと蓋のそばで撮った写真でも 50m を超えうる
--   - 図鑑の docs/api/manholes.json（毎朝 export_app_snapshot.py がここから作る）を読む画面
--   - デザインマンホール投稿の「50m 以内にポケふたがあるか」の確認
-- 住所（address）は変えない（前例 #544・#564・#577 と同じく位置だけ直す）。
-- シード（supabase/seed/02_manhole.sql）には 487 以降が入っていないので変えない。
--
-- 今の座標が 11/9 の値のときだけ書き換える（誰かが先に直していたら何もしない）。
--
-- ロールバック:
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(128.101938 26.661031)') WHERE id = 488;
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(128.153484 26.631012)') WHERE id = 489;
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(131.327837 25.944616)') WHERE id = 490;

UPDATE public.manhole AS m
SET location = extensions.ST_GeogFromText(v.new_point)
FROM (VALUES
  (488, 'SRID=4326;POINT(128.101897 26.661075)', 26.661031::float8, 128.101938::float8),
  (489, 'SRID=4326;POINT(128.153628 26.6308)',   26.631012::float8, 128.153484::float8),
  (490, 'SRID=4326;POINT(131.327658 25.943922)', 25.944616::float8, 131.327837::float8)
) AS v(id, new_point, old_lat, old_lng)
WHERE m.id = v.id
  AND abs(extensions.ST_Y(m.location::extensions.geometry) - v.old_lat) < 1e-6
  AND abs(extensions.ST_X(m.location::extensions.geometry) - v.old_lng) < 1e-6;
