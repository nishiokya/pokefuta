-- 諸塚（182）のポケふたの manhole.location を直す（2026-12-29）
--
-- 公式の緯度経度は、実際の設置場所から西北西へ約32m ずれている。蓋は国道327号沿いの建物2棟の間を
-- 川へ抜ける広場にある。Google ストリートビュー（2024-04 撮影）で国道から広場を見た正面に蓋があり、
-- 現地を知る人からも同じ位置の情報をもらった。投稿の撮影位置（visit.shot_location）のうち、公式から
-- 29〜39m にまとまった3枚の中央に合わせる（残りの1枚は公式から約5m で、見える蓋の位置と合わない）。
-- 図鑑（pokefuta-tracker）は dataset/pokefuta_coord_overrides.json で同じ座標に上書きする。
-- tools/generate_manhole_sql.py は図鑑の公開 ndjson を読むので、流し直しても同じ座標になる。
--
-- 効くところ（20261227130000_fix_manhole_location_8.sql と同じ）:
--   - 投稿時のサーバ側の距離チェック（/api/image-upload の 50m／近くの候補から選んだときの 300m）
--   - 図鑑の docs/api/manholes.json（毎朝 export_app_snapshot.py がここから作る）を読む画面
--   - デザインマンホール投稿の「50m 以内にポケふたがあるか」の確認
-- 動かす距離は約32m で、撮影位置がある4枚のうち3枚は新しい座標のほうに近い。
--
-- 今の座標が直す前の値のときだけ書き換える（誰かが先に直していたら何もしない）。
--
-- ロールバック:
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(131.331498 32.509811)') WHERE id = 182;

UPDATE public.manhole AS m
SET location = extensions.ST_GeogFromText(v.new_point)
FROM (VALUES
  (182, 'SRID=4326;POINT(131.331161 32.509872)', 32.509811::float8, 131.331498::float8)
) AS v(id, new_point, old_lat, old_lng)
WHERE m.id = v.id
  AND abs(extensions.ST_Y(m.location::extensions.geometry) - v.old_lat) < 1e-6
  AND abs(extensions.ST_X(m.location::extensions.geometry) - v.old_lng) < 1e-6;
