-- ポケふた8枚の manhole.location を直す（2026-12-27）
--
-- (1) 公式の緯度経度が実際の設置場所とずれている7枚。投稿の撮影位置（visit.shot_location）を
-- 1人1点にした中央値が、公式の座標から21〜34m離れた1か所に同じ向きでまとまっている。国土地理院の航空写真で、中央値が建物の前や広場など蓋のありそうな場所に
-- 当たり、公式のピンは屋根の上・駐車場・中庭などにあることを確かめた。
--   4   指宿市 砂むし会館砂楽:      北へ約21m
--   13  普代村 道の駅青の国ふだい:  南南西へ約21m
--   22  住田町 上有住:              西へ約22m
--   89  相馬市 尾浜:                東へ約23m
--   96  川内村 下川内:              南東へ約34m
--   120 白石市 益岡町:              北へ約26m
--   269 九戸村 道の駅おりつめ:      東北東へ約25m
-- 新しい座標は撮影位置の中央。図鑑（pokefuta-tracker）は dataset/pokefuta_coord_overrides.json で同じ座標に
-- 上書きしている。tools/generate_manhole_sql.py は図鑑の公開 ndjson を読むので、流し直しても同じ座標になる。
--
-- (2) 469 輪島市 輪島市文化会館: 公式の座標は 2026-07-25 に今の値へ動いたが、写真館は前の値のままだった
--     （約21m）。投稿の撮影位置の中央は今の公式の座標から約7mなので、公式の座標に合わせる。図鑑は上書きしない。
--
-- 効くところ（20261123150000_fix_manhole_location_64_114.sql と同じ）:
--   - 投稿時のサーバ側の距離チェック（/api/image-upload の 50m／近くの候補から選んだときの 300m）
--   - 図鑑の docs/api/manholes.json（毎朝 export_app_snapshot.py がここから作る）を読む画面
--     （投稿画面の蓋の候補、近くの蓋、地図、詳細）。スナップショットは翌朝の日次ジョブで追いつく
--   - デザインマンホール投稿の「50m 以内にポケふたがあるか」の確認
-- どれも動かす距離は 34m 以下で、今の投稿の撮影位置は新しい座標のほうに近い。
--
-- 今の座標が直す前の値のときだけ書き換える（誰かが先に直していたら何もしない）。
--
-- ロールバック:
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(130.651972 31.229417)') WHERE id = 4;
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(141.885736 40.002821)') WHERE id = 13;
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(141.68432 39.242903)') WHERE id = 22;
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(140.963244 37.827708)') WHERE id = 89;
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(140.82162 37.329458)') WHERE id = 96;
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(140.61735 38.002511)') WHERE id = 120;
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(141.416759 40.24854)') WHERE id = 269;
--   UPDATE public.manhole SET location = extensions.ST_GeogFromText('SRID=4326;POINT(136.906156 37.389147)') WHERE id = 469;

UPDATE public.manhole AS m
SET location = extensions.ST_GeogFromText(v.new_point)
FROM (VALUES
  (4,   'SRID=4326;POINT(130.652 31.229607)',      31.229417::float8, 130.651972::float8),
  (13,  'SRID=4326;POINT(141.885653 40.002642)',   40.002821::float8, 141.885736::float8),
  (22,  'SRID=4326;POINT(141.684067 39.242919)',   39.242903::float8, 141.68432::float8),
  (89,  'SRID=4326;POINT(140.9635 37.827758)',     37.827708::float8, 140.963244::float8),
  (96,  'SRID=4326;POINT(140.821822 37.329194)',   37.329458::float8, 140.82162::float8),
  (120, 'SRID=4326;POINT(140.617411 38.002736)',   38.002511::float8, 140.61735::float8),
  (269, 'SRID=4326;POINT(141.417031 40.248633)',   40.24854::float8,  141.416759::float8),
  (469, 'SRID=4326;POINT(136.90625 37.388972)',    37.389147::float8, 136.906156::float8)
) AS v(id, new_point, old_lat, old_lng)
WHERE m.id = v.id
  AND abs(extensions.ST_Y(m.location::extensions.geometry) - v.old_lat) < 1e-6
  AND abs(extensions.ST_X(m.location::extensions.geometry) - v.old_lng) < 1e-6;
