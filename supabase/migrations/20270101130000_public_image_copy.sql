-- 公開写真の縮小版を img.pokefuta.com（公開バケット）へ置くための台帳。
--
-- 公開バケットに置いた物は誰でも見られるので、「何を置いたか」を置く前に必ずここへ書き、
-- 公開でなくなったら DB のトリガーが撤去待ちにする。API・直接 SQL・連鎖削除のどれで変わっても拾う。
-- 実際の複写と削除は写真館の /api/internal/public-images（src/lib/public-image-sync.ts）が行う。
--
-- 状態:
--   copying … 複写中（複写の前に書く）。lease_until を過ぎたら撤去待ちにしてやり直す
--   live    … 公開中で、複写も済んだ
--   doomed  … 撤去待ち。lease_until を過ぎてから消す（複写中だった物が後から届くのを待つ）。消したら行も消す
--   failed  … 元の縮小版が無いなど。lease_until を過ぎたらもう一度試す
--
-- キーは置くたびに新しい乱数。再公開しても前の URL は生き返らない。
--
-- 戻す場合（先に公開バケットの u/ を空にする）:
--   DROP TRIGGER public_image_doom ON public.visit;
--   DROP TRIGGER public_image_doom_update ON public.photo;
--   DROP TRIGGER public_image_doom_delete ON public.photo;
--   DROP TRIGGER public_image_doom_update ON public.design_manhole;
--   DROP TRIGGER public_image_doom_delete ON public.design_manhole;
--   DROP FUNCTION public.public_image_doom_trigger(), public.public_image_claim(text, integer, uuid[]),
--     public.public_image_finalize(text, text), public.public_image_fail(text), public.public_image_doom_invalid(),
--     public.public_image_doomed(integer), public.public_image_forget(text[]), public.public_image_unknown(text[]),
--     public.public_image_live(text, integer), public.public_image_doom_missing(text[]), public.public_image_status();
--   DROP TABLE public.public_image_copy;

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.public_image_copy (
  key text PRIMARY KEY DEFAULT 'u/' || gen_random_uuid() || '.webp',
  kind text NOT NULL CHECK (kind IN ('photo', 'design')),
  target_id uuid NOT NULL,
  source_key text NOT NULL,
  state text NOT NULL DEFAULT 'copying' CHECK (state IN ('copying', 'live', 'doomed', 'failed')),
  lease_until timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
  doomed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((state = 'doomed') = (doomed_at IS NOT NULL))
);
-- 外部キーは張らない。元の行が消えた後も、撤去が済むまで台帳に残す必要がある
COMMENT ON TABLE public.public_image_copy IS
  '公開バケットに置いた縮小版の台帳。元の行が消えても、撤去が済むまで残す';
CREATE UNIQUE INDEX public_image_copy_current ON public.public_image_copy (kind, target_id) WHERE state <> 'doomed';
CREATE INDEX public_image_copy_doomed ON public.public_image_copy (lease_until) WHERE state = 'doomed';

ALTER TABLE public.public_image_copy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.public_image_copy FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.public_image_copy TO service_role;

-- ---------------------------------------------------------------------------
-- 公開でなくなった・元の画像が替わった・行が消えた → 撤去待ち
-- 利用者の操作（非公開・削除）の中で動くので SECURITY DEFINER。することは印をつけるだけ
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.public_image_doom_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'visit' THEN
    UPDATE public.public_image_copy AS c
    SET state = 'doomed', doomed_at = now()
    FROM public.photo AS p
    WHERE p.visit_id = OLD.id AND c.kind = 'photo' AND c.target_id = p.id AND c.state IN ('copying', 'live');
  ELSE
    UPDATE public.public_image_copy AS c
    SET state = 'doomed', doomed_at = now()
    WHERE c.kind = CASE TG_TABLE_NAME WHEN 'photo' THEN 'photo' ELSE 'design' END
      AND c.target_id = OLD.id AND c.state IN ('copying', 'live');
  END IF;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.public_image_doom_trigger() FROM PUBLIC, anon, authenticated, service_role;

-- visit の削除は photo の連鎖削除が拾う
CREATE TRIGGER public_image_doom AFTER UPDATE OF is_public ON public.visit
  FOR EACH ROW WHEN (OLD.is_public IS TRUE AND NEW.is_public IS NOT TRUE)
  EXECUTE FUNCTION public.public_image_doom_trigger();
CREATE TRIGGER public_image_doom_update AFTER UPDATE OF storage_key, visit_id ON public.photo
  FOR EACH ROW WHEN (OLD.storage_key IS DISTINCT FROM NEW.storage_key OR OLD.visit_id IS DISTINCT FROM NEW.visit_id)
  EXECUTE FUNCTION public.public_image_doom_trigger();
CREATE TRIGGER public_image_doom_delete AFTER DELETE ON public.photo
  FOR EACH ROW EXECUTE FUNCTION public.public_image_doom_trigger();
CREATE TRIGGER public_image_doom_update AFTER UPDATE ON public.design_manhole
  FOR EACH ROW WHEN (OLD.storage_key IS DISTINCT FROM NEW.storage_key
                     OR (OLD.status = 'published' AND NEW.status IS DISTINCT FROM 'published'))
  EXECUTE FUNCTION public.public_image_doom_trigger();
CREATE TRIGGER public_image_doom_delete AFTER DELETE ON public.design_manhole
  FOR EACH ROW EXECUTE FUNCTION public.public_image_doom_trigger();

-- ---------------------------------------------------------------------------
-- 処理役（service_role）だけが呼ぶ関数。SECURITY INVOKER なので、表の権限が無い人が呼んでも動かない
-- ---------------------------------------------------------------------------

-- 複写する物を選び、複写の前に台帳へ書く
CREATE FUNCTION public.public_image_claim(p_kind text, p_limit integer, p_ids uuid[] DEFAULT NULL)
RETURNS TABLE (key text, source_key text)
LANGUAGE plpgsql
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  DELETE FROM public.public_image_copy AS c WHERE c.state = 'failed' AND c.lease_until < now();
  IF p_kind = 'photo' THEN
    RETURN QUERY
    INSERT INTO public.public_image_copy AS n (kind, target_id, source_key)
    SELECT 'photo', p.id, p.storage_key
    FROM public.photo AS p JOIN public.visit AS v ON v.id = p.visit_id
    WHERE v.is_public IS TRUE AND p.storage_key IS NOT NULL AND (p_ids IS NULL OR p.id = ANY (p_ids))
      AND NOT EXISTS (SELECT 1 FROM public.public_image_copy AS c
                      WHERE c.kind = 'photo' AND c.target_id = p.id AND c.state <> 'doomed')
    ORDER BY p.created_at DESC, p.id
    LIMIT least(greatest(p_limit, 0), 200)
    ON CONFLICT DO NOTHING
    RETURNING n.key, n.source_key;
  ELSIF p_kind = 'design' THEN
    RETURN QUERY
    INSERT INTO public.public_image_copy AS n (kind, target_id, source_key)
    SELECT 'design', d.id, d.storage_key
    FROM public.design_manhole AS d
    WHERE d.status = 'published' AND (p_ids IS NULL OR d.id = ANY (p_ids))
      AND NOT EXISTS (SELECT 1 FROM public.public_image_copy AS c
                      WHERE c.kind = 'design' AND c.target_id = d.id AND c.state <> 'doomed')
    ORDER BY d.created_at DESC, d.id
    LIMIT least(greatest(p_limit, 0), 200)
    ON CONFLICT DO NOTHING
    RETURNING n.key, n.source_key;
  ELSE
    RAISE EXCEPTION 'public_image_claim: 知らない種類 %', p_kind USING ERRCODE = '22023';
  END IF;
END;
$$;

-- 複写が済んだ後に、まだ公開中で元の画像も同じかを確かめて確定する。違えば撤去待ちにして false。
-- 元の行をロックしてから確かめるので、同時に非公開にする操作は、確定の後にトリガーが拾う。
-- ロックの順は visit → photo → 台帳（非公開・連鎖削除と同じ）
CREATE FUNCTION public.public_image_finalize(p_key text, p_source_key text)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_kind text;
  v_target uuid;
  v_visit uuid;
  v_ok boolean := false;
BEGIN
  SELECT c.kind, c.target_id INTO v_kind, v_target FROM public.public_image_copy AS c WHERE c.key = p_key;
  IF v_kind = 'photo' THEN
    SELECT p.visit_id INTO v_visit FROM public.photo AS p WHERE p.id = v_target;
    PERFORM 1 FROM public.visit AS v WHERE v.id = v_visit AND v.is_public IS TRUE FOR SHARE;
    IF FOUND THEN
      PERFORM 1 FROM public.photo AS p
      WHERE p.id = v_target AND p.visit_id = v_visit AND p.storage_key = p_source_key FOR SHARE;
      v_ok := FOUND;
    END IF;
  ELSIF v_kind = 'design' THEN
    PERFORM 1 FROM public.design_manhole AS d
    WHERE d.id = v_target AND d.status = 'published' AND d.storage_key = p_source_key FOR SHARE;
    v_ok := FOUND;
  END IF;

  IF v_ok THEN
    UPDATE public.public_image_copy AS c SET state = 'live', lease_until = now()
    WHERE c.key = p_key AND c.state = 'copying' AND c.source_key = p_source_key;
    IF FOUND THEN RETURN true; END IF;
  END IF;
  -- 複写はもう終わっているので、待たずに消してよい
  UPDATE public.public_image_copy AS c
  SET state = 'doomed', doomed_at = coalesce(c.doomed_at, now()), lease_until = now()
  WHERE c.key = p_key AND c.state IN ('copying', 'doomed');
  RETURN false;
END;
$$;

-- 何も置かないまま諦めた（元の縮小版が無いなど）。1日後にもう一度試す
CREATE FUNCTION public.public_image_fail(p_key text)
RETURNS void
LANGUAGE sql
SET search_path = ''
AS $$
  UPDATE public.public_image_copy SET state = 'failed', lease_until = now() + interval '1 day'
  WHERE key = p_key AND state = 'copying';
$$;

-- 途中で止まった複写と、公開でない物が残っていないかを見る（トリガーの保険）。撤去待ちにした件数を返す
CREATE FUNCTION public.public_image_doom_invalid()
RETURNS TABLE (expired integer, invalid integer)
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  UPDATE public.public_image_copy AS c SET state = 'doomed', doomed_at = now()
  WHERE c.state = 'copying' AND c.lease_until < now();
  GET DIAGNOSTICS expired = ROW_COUNT;

  UPDATE public.public_image_copy AS c SET state = 'doomed', doomed_at = now()
  WHERE c.state = 'live' AND NOT CASE c.kind
    WHEN 'photo' THEN EXISTS (
      SELECT 1 FROM public.photo AS p JOIN public.visit AS v ON v.id = p.visit_id
      WHERE p.id = c.target_id AND p.storage_key = c.source_key AND v.is_public IS TRUE)
    ELSE EXISTS (
      SELECT 1 FROM public.design_manhole AS d
      WHERE d.id = c.target_id AND d.storage_key = c.source_key AND d.status = 'published')
  END;
  GET DIAGNOSTICS invalid = ROW_COUNT;
  RETURN NEXT;
END;
$$;

CREATE FUNCTION public.public_image_doomed(p_limit integer)
RETURNS TABLE (key text)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT c.key FROM public.public_image_copy AS c
  WHERE c.state = 'doomed' AND c.lease_until <= now()
  ORDER BY c.lease_until LIMIT least(greatest(p_limit, 0), 1000);
$$;

-- 公開バケットから消し終えた物の行を消す
CREATE FUNCTION public.public_image_forget(p_keys text[])
RETURNS integer
LANGUAGE sql
SET search_path = ''
AS $$
  WITH d AS (DELETE FROM public.public_image_copy WHERE key = ANY (p_keys) AND state = 'doomed' RETURNING 1)
  SELECT count(*)::integer FROM d;
$$;

-- 点検: バケットにあるのに台帳に無い物（台帳は複写の前に書くので、あれば必ず消してよい）
CREATE FUNCTION public.public_image_unknown(p_keys text[])
RETURNS TABLE (key text)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT k FROM unnest(p_keys) AS k
  WHERE NOT EXISTS (SELECT 1 FROM public.public_image_copy AS c WHERE c.key = k);
$$;

-- 点検: 公開中のはずのキーを順に返す
CREATE FUNCTION public.public_image_live(p_after text, p_limit integer)
RETURNS TABLE (key text)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT c.key FROM public.public_image_copy AS c
  WHERE c.state = 'live' AND c.key > p_after ORDER BY c.key LIMIT least(greatest(p_limit, 1), 1000);
$$;

-- 点検: 台帳にあるのにバケットに無い物。撤去待ちにすれば、次の複写で作り直される
CREATE FUNCTION public.public_image_doom_missing(p_keys text[])
RETURNS integer
LANGUAGE sql
SET search_path = ''
AS $$
  WITH d AS (UPDATE public.public_image_copy SET state = 'doomed', doomed_at = now()
             WHERE key = ANY (p_keys) AND state = 'live' RETURNING 1)
  SELECT count(*)::integer FROM d;
$$;

CREATE FUNCTION public.public_image_status()
RETURNS TABLE (live integer, copying integer, doomed integer, failed integer, oldest_doomed_minutes integer)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (count(*) FILTER (WHERE state = 'live'))::integer, (count(*) FILTER (WHERE state = 'copying'))::integer,
         (count(*) FILTER (WHERE state = 'doomed'))::integer, (count(*) FILTER (WHERE state = 'failed'))::integer,
         coalesce(floor(extract(epoch FROM now() - min(doomed_at)) / 60), 0)::integer
  FROM public.public_image_copy;
$$;

DO $$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_catalog.pg_proc AS p
           WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'public\_image\_%'
             AND p.proname <> 'public_image_doom_trigger'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;

COMMIT;
