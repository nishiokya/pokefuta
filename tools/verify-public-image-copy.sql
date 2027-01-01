-- 公開画像の台帳（public_image_copy）を、ローカルスタックで実際にロールを切り替えて確認する。
-- 期待と違えば EXCEPTION で落ちる。最後に全部巻き戻す。
-- マイグレーション: supabase/migrations/20270101130000_public_image_copy.sql
BEGIN;
DO $$
DECLARE
  a uuid := gen_random_uuid(); m bigint; f regprocedure; r record;
  vis uuid[] := ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 7));
  pho uuid[] := ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 7));
  des uuid[] := ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 3));
  i int; n int; k text; k2 text; src text; ok boolean;
BEGIN
  SELECT id INTO m FROM public.manhole ORDER BY id LIMIT 1;
  IF m IS NULL THEN RAISE EXCEPTION 'manhole が1件も無い。シードを流してから実行すること'; END IF;
  INSERT INTO auth.users (id, instance_id, aud, role, email) VALUES
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', a || '@example.test');
  -- 7番だけ最初から非公開
  FOR i IN 1..7 LOOP
    INSERT INTO public.visit (id, user_id, manhole_id, shot_at, is_public) VALUES (vis[i], a, m, now(), i < 7);
    INSERT INTO public.photo (id, visit_id, manhole_id, storage_key)
    VALUES (pho[i], vis[i], m, 'photos/original/2026/01/' || gen_random_uuid() || '.jpg');
  END LOOP;
  FOR i IN 1..3 LOOP
    INSERT INTO public.design_manhole (id, latitude, longitude, storage_key, content_type, status, created_by)
    VALUES (des[i], 24.0 + i, 153.9, 'photos/design/original/2026/01/' || gen_random_uuid() || '.jpg', 'image/jpeg', 'published', a);
  END LOOP;

  -- 1. 利用者は台帳を読めず、関数も呼べない
  FOREACH k IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_table_privilege(k, 'public.public_image_copy', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') THEN
      RAISE EXCEPTION '[1] % が台帳の権限を持つ', k; END IF;
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'public\_image\_%' LOOP
      IF has_function_privilege(k, f, 'EXECUTE') THEN RAISE EXCEPTION '[1] % が % を呼べる', k, f; END IF;
    END LOOP;
  END LOOP;

  SET LOCAL ROLE service_role;
  -- 2. 公開の物だけが選ばれ、二重には選ばれない
  SELECT count(*) INTO n FROM public.public_image_claim('photo', 50, pho);
  IF n <> 6 THEN RAISE EXCEPTION '[2] 公開写真 6 件のはずが % 件', n; END IF;
  SELECT count(*) INTO n FROM public.public_image_claim('photo', 50, pho);
  IF n <> 0 THEN RAISE EXCEPTION '[2] 二重に選ばれた'; END IF;
  SELECT count(*) INTO n FROM public.public_image_claim('design', 50, des);
  IF n <> 3 THEN RAISE EXCEPTION '[2] 公開デザイン 3 件のはずが % 件', n; END IF;
  -- 1〜5 と design を確定。6 は複写中のまま
  FOR r IN SELECT c.key, c.source_key FROM public.public_image_copy c WHERE c.target_id = ANY (pho[1:5] || des) LOOP
    IF NOT public.public_image_finalize(r.key, r.source_key) THEN RAISE EXCEPTION '[2] 確定できない'; END IF;
  END LOOP;
  RESET ROLE;

  -- 3. 利用者の操作と運用側の変更で撤去待ちになる
  PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE public.visit SET is_public = false WHERE id = vis[1];   -- 非公開
  DELETE FROM public.photo WHERE id = pho[2];                    -- 写真の削除
  DELETE FROM public.visit WHERE id = vis[3];                    -- 訪問の削除（連鎖）
  UPDATE public.visit SET is_public = false WHERE id = vis[6];   -- 複写中に非公開
  UPDATE public.visit SET comment = 'x' WHERE id = vis[5];       -- 関係ない更新
  RESET ROLE;
  UPDATE public.photo SET storage_key = 'photos/original/2026/01/' || gen_random_uuid() || '.jpg' WHERE id = pho[4]; -- 回転
  UPDATE public.design_manhole SET status = 'hidden' WHERE id = des[1];
  DELETE FROM public.design_manhole WHERE id = des[2];
  FOR r IN SELECT x.id, c.state FROM unnest(pho[1:4] || pho[6] || des[1:2]) x(id) LEFT JOIN public.public_image_copy c ON c.target_id = x.id LOOP
    IF r.state IS DISTINCT FROM 'doomed' THEN RAISE EXCEPTION '[3] % が撤去待ちでない: %', r.id, r.state; END IF;
  END LOOP;
  SELECT count(*) INTO n FROM public.public_image_copy WHERE target_id IN (pho[5], des[3]) AND state = 'live';
  IF n <> 2 THEN RAISE EXCEPTION '[3] 関係ない物まで撤去待ちになった'; END IF;

  SET LOCAL ROLE service_role;
  -- 4. 複写中だった物は、期限まで消しに行かない。確定しようとすると false で、すぐ消せるようになる
  SELECT c.key, c.source_key INTO k, src FROM public.public_image_copy c WHERE c.target_id = pho[6];
  IF EXISTS (SELECT 1 FROM public.public_image_doomed(1000) d WHERE d.key = k) THEN RAISE EXCEPTION '[4] 複写中の物を消しに行く'; END IF;
  IF public.public_image_finalize(k, src) THEN RAISE EXCEPTION '[4] 非公開の写真を確定できた'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.public_image_doomed(1000) d WHERE d.key = k) THEN RAISE EXCEPTION '[4] 撤去の対象に出ない'; END IF;

  -- 5. 消し終えるまで行は残り、公開中の行は forget で消えない
  SELECT c.key INTO k2 FROM public.public_image_copy c WHERE c.target_id = pho[5];
  n := public.public_image_forget(ARRAY[k, k2]);
  IF n <> 1 OR NOT EXISTS (SELECT 1 FROM public.public_image_copy c WHERE c.key = k2) THEN RAISE EXCEPTION '[5] forget が公開中の行を消した'; END IF;

  -- 6. 再公開すると別のキーになる
  SELECT c.key INTO k FROM public.public_image_copy c WHERE c.target_id = pho[1];
  RESET ROLE; UPDATE public.visit SET is_public = true WHERE id = vis[1]; SET LOCAL ROLE service_role;
  SELECT c.key, c.source_key INTO k2, src FROM public.public_image_claim('photo', 50, pho[1:1]) c;
  IF k2 IS NULL OR k2 = k THEN RAISE EXCEPTION '[6] 前のキーが生き返った'; END IF;

  -- 7. 途中で止まった複写は期限切れで撤去待ち
  RESET ROLE; UPDATE public.public_image_copy SET lease_until = now() - interval '1 second' WHERE key = k2; SET LOCAL ROLE service_role;
  SELECT * INTO r FROM public.public_image_doom_invalid();
  IF r.expired <> 1 OR r.invalid <> 0 THEN RAISE EXCEPTION '[7] 期限切れの扱いが違う: %', r; END IF;
  RESET ROLE;

  -- 8. トリガーをすり抜けても点検が拾う
  ALTER TABLE public.visit DISABLE TRIGGER public_image_doom;
  UPDATE public.visit SET is_public = false WHERE id = vis[5];
  ALTER TABLE public.visit ENABLE TRIGGER public_image_doom;
  SET LOCAL ROLE service_role;
  SELECT * INTO r FROM public.public_image_doom_invalid();
  IF r.invalid <> 1 THEN RAISE EXCEPTION '[8] 点検が拾わない: %', r; END IF;

  -- 9. 台帳に無い物・バケットに無い物
  SELECT c.key INTO k FROM public.public_image_copy c WHERE c.target_id = des[3];
  SELECT count(*) INTO n FROM public.public_image_unknown(ARRAY[k, 'u/none.webp']);
  IF n <> 1 THEN RAISE EXCEPTION '[9] 台帳に無い物の判定が違う'; END IF;
  IF public.public_image_doom_missing(ARRAY[k]) <> 1 THEN RAISE EXCEPTION '[9] 無い物を撤去待ちにできない'; END IF;
  -- 10. 諦めた物は、期限までは選ばれない
  SELECT c.key INTO k FROM public.public_image_claim('design', 50, des[3:3]) c;
  PERFORM public.public_image_fail(k);
  SELECT count(*) INTO n FROM public.public_image_claim('design', 50, des[3:3]);
  IF n <> 0 THEN RAISE EXCEPTION '[10] 諦めた物がすぐ選ばれた'; END IF;
  PERFORM * FROM public.public_image_status();
  RESET ROLE;
  RAISE NOTICE 'verify-public-image-copy: 全項目合格';
END $$;
ROLLBACK;
