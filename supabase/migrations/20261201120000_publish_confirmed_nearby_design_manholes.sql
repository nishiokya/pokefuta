-- 公式ポケふたから 50m 以内のデザインマンホール投稿を、投稿者が「別のマンホールです」と
-- 確かめていれば確認待ち（needs_review）にせず、そのまま公開する。
--
-- 20260808000000 から、50m 以内の投稿は確かめていても needs_review になっていた。
-- ところが公開へ切り替える画面も手順も無く、2026-08-14 から 41 枚が止まっていた
-- （20261201100000 で全部を写真で見て公開。41 枚とも別の蓋で、公式ポケふたそのものは 0 枚）。
-- 確認する人がいない確認待ちは、投稿者を待たせるだけなので外す。
--
-- 変えるのは「確かめた投稿」だけ:
--   - nearby_official_manhole_confirmed_at がある（アプリが「別のマンホールです」を選んだときだけ入れる）→ published のまま
--   - 無い（アプリを通らない直接の INSERT など）→ 今までどおり needs_review
-- 近接情報（nearby_official_manhole_id / distance_m）は今までどおり DB が計算して入れるので、
-- 後から 50m 以内の投稿を見直せる。圏外では confirmed_at も消す（今までどおり）。

CREATE OR REPLACE FUNCTION public.enforce_design_manhole_nearby_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  candidate_id INTEGER;
  candidate_distance_m DOUBLE PRECISION;
  submitted_location extensions.geography;
BEGIN
  submitted_location := extensions.ST_SetSRID(
    extensions.ST_MakePoint(NEW.longitude, NEW.latitude),
    4326
  )::extensions.geography;

  SELECT m.id, extensions.ST_Distance(m.location, submitted_location)
    INTO candidate_id, candidate_distance_m
  FROM public.manhole AS m
  WHERE m.is_active = TRUE
    AND extensions.ST_DWithin(m.location, submitted_location, 50)
  ORDER BY extensions.ST_Distance(m.location, submitted_location), m.id
  LIMIT 1;

  IF candidate_id IS NOT NULL THEN
    NEW.nearby_official_manhole_id := candidate_id;
    NEW.nearby_official_manhole_distance_m := ROUND(candidate_distance_m)::INTEGER;
    IF NEW.status = 'published' AND NEW.nearby_official_manhole_confirmed_at IS NULL THEN
      NEW.status := 'needs_review';
    END IF;
  ELSE
    NEW.nearby_official_manhole_id := NULL;
    NEW.nearby_official_manhole_distance_m := NULL;
    NEW.nearby_official_manhole_confirmed_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_design_manhole_nearby_review() FROM PUBLIC;

COMMENT ON COLUMN public.design_manhole.nearby_official_manhole_confirmed_at IS
  'User explicitly confirmed this is a different lid; the row stays published. Without it a row within 50m becomes needs_review.';
