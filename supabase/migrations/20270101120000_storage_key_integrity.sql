-- storage_key の整合性を DB 側で担保する。
--
-- storage_key はサーバーが採番し、画像の配信と削除はこの値を基準に動く。アプリの API 層は
-- 境界にならない（anon キーで PostgREST を直接叩ける）ので、次を DB の権限と制約で守る:
--   1. photo の行は利用者の権限では更新しない（アプリに利用者権限での UPDATE は無い。
--      採点・回転は scoring の SECURITY DEFINER 関数、付け替えはマイグレーションで行う）
--   2. 利用者が登録できるのは、まだ一度も使われていない storage_key だけ。
--      行が消えたり storage_key が差し替わったりした後も、使用済みの記録は残す
--   3. 表ごとに決まった置き場所の storage_key だけを受け付ける
--
-- アプリは投稿のたびに新しい UUID でキーを作るので、正規の投稿が 2 に当たることはない。
-- 運用側（マイグレーション・SECURITY DEFINER 関数）は、使用済みのキーも扱える
-- （デザインふた投稿を公式の蓋へ移すときや、回転を取り消すときに同じキーを使う）。
--
-- 適用前に本番で確認（2027-01-01）: photo の重複 0、形の違反は photo・photo_context_image とも 0。
--
-- 戻す場合:
--   DROP TRIGGER storage_key_claim_user ON public.photo;  -- design_manhole / photo_context_image も同様
--   DROP TRIGGER storage_key_claim_ops ON public.photo;   -- 同上
--   DROP FUNCTION public.claim_storage_key(); DROP TABLE public.used_storage_key;
--   ALTER TABLE public.photo_context_image DROP CONSTRAINT photo_context_image_storage_key_format;
--   ALTER POLICY users_insert_own_photos ON public.photo WITH CHECK (EXISTS (
--     SELECT 1 FROM public.visit WHERE visit.id = photo.visit_id AND visit.user_id = auth.uid()));
--   GRANT UPDATE ON public.photo TO anon, authenticated;

-- 途中までの状態を残さないよう、適用ツールに頼らず1つのトランザクションにする。
BEGIN;
SET LOCAL lock_timeout = '5s';
-- 登録が終わるまで書き込みを待たせ、一括登録から漏れるキーを出さない（読み取りは止めない）
LOCK TABLE public.photo, public.design_manhole, public.photo_context_image IN SHARE ROW EXCLUSIVE MODE;

-- 1. 利用者の権限での更新をやめる（テーブル単位で剥がすと列単位の UPDATE も消える）
REVOKE UPDATE ON public.photo FROM PUBLIC, anon, authenticated;

-- 2. 使用済みの記録。縮小版のキーは拡張子を除いた部分から導くので、その単位で持つ。
--    誰が使ったかは持たない。
CREATE TABLE public.used_storage_key (
  stem text PRIMARY KEY
);
COMMENT ON TABLE public.used_storage_key IS
  '一度でも使われた storage_key（拡張子なし）。行の削除・差し替えの後も消さない。claim_storage_key() だけが書く';
ALTER TABLE public.used_storage_key ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.used_storage_key FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.claim_storage_key()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_stem text := regexp_replace(NEW.storage_key, '\.[^./]+$', '');
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.storage_key IS NOT DISTINCT FROM OLD.storage_key THEN
    RETURN NULL;
  END IF;
  IF v_stem IS NULL THEN
    RETURN NULL;
  END IF;
  -- user: 使用済みなら unique_violation で投稿ごと失敗させる（同時実行も主キーで直列になる）
  IF TG_ARGV[0] = 'user' THEN
    INSERT INTO public.used_storage_key (stem) VALUES (v_stem);
  ELSE
    INSERT INTO public.used_storage_key (stem) VALUES (v_stem) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.claim_storage_key() FROM PUBLIC, anon, authenticated;

-- WHEN は書き込んだ側のロールで評価される（関数の中では current_user が所有者になる）。
-- 利用者が呼べる SECURITY DEFINER 関数や service_role の処理は運用側の扱いになる。
-- そこで外から受け取った storage_key を書く処理を足すときは、その中で未使用を確かめること。
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['photo', 'design_manhole', 'photo_context_image'] LOOP
    EXECUTE format(
      'CREATE TRIGGER storage_key_claim_user AFTER INSERT OR UPDATE OF storage_key ON public.%I
         FOR EACH ROW WHEN (current_user IN (''anon'', ''authenticated''))
         EXECUTE FUNCTION public.claim_storage_key(''user'')', t);
    EXECUTE format(
      'CREATE TRIGGER storage_key_claim_ops AFTER INSERT OR UPDATE OF storage_key ON public.%I
         FOR EACH ROW WHEN (current_user NOT IN (''anon'', ''authenticated''))
         EXECUTE FUNCTION public.claim_storage_key(''ops'')', t);
  END LOOP;
END $$;

INSERT INTO public.used_storage_key (stem)
SELECT regexp_replace(k, '\.[^./]+$', '') FROM (
  SELECT storage_key FROM public.photo
  UNION ALL SELECT storage_key FROM public.design_manhole
  UNION ALL SELECT storage_key FROM public.photo_context_image
  -- 20261230160000 で差し替えた元の画像（消さずに残してある）
  UNION ALL SELECT 'photos/design/original/2026/12/34e19e1a-98f9-44cc-bbe5-3fc4ac8deaeb.jpg'
) AS s(k)
WHERE k IS NOT NULL
ON CONFLICT DO NOTHING;

-- 3. 置き場所の検査。design_manhole には既に design_manhole_storage_key_prefix がある。
--    photo には design 由来のキーもあるが、それは運用側が入れるもので利用者からは受け付けない。
ALTER POLICY users_insert_own_photos ON public.photo
  WITH CHECK (
    storage_key ~ '^photos/original/[0-9]{4}/[0-9]{2}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$'
    AND EXISTS (
      SELECT 1 FROM public.visit
      WHERE visit.id = photo.visit_id AND visit.user_id = auth.uid()
    )
  );

ALTER TABLE public.photo_context_image
  ADD CONSTRAINT photo_context_image_storage_key_format CHECK (
    storage_key ~ '^photos/context/original/[0-9]{4}/[0-9]{2}/manholes/[0-9]+/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png|heic|heif|webp)$'
  );

COMMIT;
