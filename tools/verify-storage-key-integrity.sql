-- storage_key の整合性を、ローカルスタックで実際にロールを切り替えて確認する。
-- 期待と違えば EXCEPTION で落ちる。最後に全部巻き戻すので行は残らない。
-- マイグレーション: supabase/migrations/20270101120000_storage_key_integrity.sql
BEGIN;
DO $$
DECLARE
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  va uuid := gen_random_uuid(); vb uuid := gen_random_uuid();
  m bigint; n int; pid uuid; cid uuid;
  ka text := 'photos/original/2026/01/' || gen_random_uuid() || '.jpg';
  kb text := 'photos/original/2026/01/' || gen_random_uuid() || '.jpg';
  kn text := 'photos/original/2026/01/' || gen_random_uuid() || '.jpg';
  kd text := 'photos/design/original/2026/01/' || gen_random_uuid();
  kc text;
  bad text;
BEGIN
  SELECT id INTO m FROM public.manhole ORDER BY id LIMIT 1;
  IF m IS NULL THEN RAISE EXCEPTION 'manhole が1件も無い。シードを流してから実行すること'; END IF;
  kc := 'photos/context/original/2026/01/manholes/' || m || '/' || gen_random_uuid() || '.jpg';
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
  SELECT u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u || '@example.test', 'x', now(), now(), now()
  FROM unnest(ARRAY[a, b]) u;
  INSERT INTO public.visit (id, user_id, manhole_id, shot_at, is_public) VALUES (va, a, m, now(), true), (vb, b, m, now(), true);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  INSERT INTO public.photo (visit_id, manhole_id, storage_key) VALUES (va, m, ka);
  INSERT INTO public.design_manhole (latitude, longitude, storage_key, content_type, status, created_by)
  VALUES (24.0, 153.9, kd || '.jpg', 'image/jpeg', 'published', a);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);

  -- 1. 通常の投稿は通る
  INSERT INTO public.photo (visit_id, manhole_id, storage_key) VALUES (vb, m, kb) RETURNING id INTO pid;

  -- 2. 自分の行でも更新できない
  BEGIN
    UPDATE public.photo SET storage_key = storage_key WHERE id = pid;
    RAISE EXCEPTION '[2] photo を更新できた';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- 3. 既にある画像を指す行は作れない
  BEGIN
    INSERT INTO public.photo (visit_id, manhole_id, storage_key) VALUES (vb, m, ka);
    RAISE EXCEPTION '[3] 同じ storage_key の photo を作れた';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.design_manhole (latitude, longitude, storage_key, content_type, status, created_by)
    VALUES (24.0, 153.9, kd || '.png', 'image/png', 'published', b);
    RAISE EXCEPTION '[3] 拡張子違いの design_manhole を作れた';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- 3b. 他人の訪問には付けられない
  BEGIN
    INSERT INTO public.photo (visit_id, manhole_id, storage_key)
    VALUES (va, m, 'photos/original/2026/01/' || gen_random_uuid() || '.jpg');
    RAISE EXCEPTION '[3b] 他人の訪問に写真を付けられた';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- 4. 採番と違う形の photo は作れない
  FOREACH bad IN ARRAY ARRAY[kd || '.jpg', replace(ka, '.jpg', '.png'), replace(ka, 'original', 'small'), kc, ka || E'\n'] LOOP
    BEGIN
      INSERT INTO public.photo (visit_id, manhole_id, storage_key) VALUES (vb, m, bad);
      RAISE EXCEPTION '[4] 形の違う storage_key が入った: %', bad;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;

  -- 5. photo_context_image: 注釈の更新は通り、別の系統の画像は指せない
  INSERT INTO public.photo_context_image (manhole_id, storage_key, content_type, source_platform, created_by)
  VALUES (m, kc, 'image/jpeg', 'ios', b) RETURNING id INTO cid;
  UPDATE public.photo_context_image SET annotation_manhole_label = 'manhole' WHERE id = cid;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION '[5] 注釈を更新できない'; END IF;
  BEGIN
    UPDATE public.photo_context_image SET storage_key = ka WHERE id = cid;
    RAISE EXCEPTION '[5] photo の画像を指せた';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- 6. 自分の写真と訪問の削除は通る
  DELETE FROM public.photo WHERE id = pid;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION '[6] 自分の写真を削除できない'; END IF;
  INSERT INTO public.photo (visit_id, manhole_id, storage_key)
  VALUES (vb, m, 'photos/original/2026/01/' || gen_random_uuid() || '.jpg');
  DELETE FROM public.visit WHERE id = vb;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION '[6] 自分の訪問を削除できない'; END IF;
  RESET ROLE;
  SELECT count(*) INTO n FROM public.photo WHERE visit_id = vb;
  IF n <> 0 THEN RAISE EXCEPTION '[6] 訪問の削除で写真の行が消えない'; END IF;

  -- 7. 運用側はキーを差し替えられ、元に戻すこともできる（使用済みでも通る）
  UPDATE public.photo SET storage_key = kn WHERE visit_id = va;
  UPDATE public.photo SET storage_key = ka WHERE visit_id = va;
  UPDATE public.photo SET storage_key = kn WHERE visit_id = va;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION '[7] 運用側で更新できない'; END IF;
  INSERT INTO public.photo (visit_id, manhole_id, storage_key) VALUES (va, m, kd || '.jpg');
  DELETE FROM public.photo_context_image WHERE id = cid;
  INSERT INTO public.visit (id, user_id, manhole_id, shot_at, is_public) VALUES (vb, b, m, now(), true);

  -- 8. 差し替え・削除で空いたキーも、利用者は登録できない
  --    ka = 差し替え前のキー、kn = 差し替え後のキー、kb = 削除済みの行のキー
  SET LOCAL ROLE authenticated;
  FOREACH bad IN ARRAY ARRAY[ka, kn, kb] LOOP
    BEGIN
      INSERT INTO public.photo (visit_id, manhole_id, storage_key) VALUES (vb, m, bad);
      RAISE EXCEPTION '[8] 使用済みの storage_key が入った: %', bad;
    EXCEPTION WHEN unique_violation THEN NULL; END;
  END LOOP;
  BEGIN
    INSERT INTO public.photo_context_image (manhole_id, storage_key, content_type, source_platform, created_by)
    VALUES (m, kc, 'image/jpeg', 'ios', b);
    RAISE EXCEPTION '[8] 削除済みの context 画像のキーが入った';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  INSERT INTO public.photo_context_image (manhole_id, storage_key, content_type, source_platform, created_by)
  VALUES (m, replace(kc, '/01/', '/02/'), 'image/jpeg', 'ios', b) RETURNING id INTO cid;
  BEGIN
    UPDATE public.photo_context_image SET storage_key = kc WHERE id = cid;
    RAISE EXCEPTION '[8] 削除済みの context 画像のキーへ更新できた';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- 9. 使用済みの記録は利用者から読めず、消せない
  BEGIN
    PERFORM 1 FROM public.used_storage_key;
    RAISE EXCEPTION '[9] used_storage_key を読めた';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM public.used_storage_key;
    RAISE EXCEPTION '[9] used_storage_key を消せた';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;

  -- 10. anon は写真を登録・更新できない
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  SET LOCAL ROLE anon;
  BEGIN
    INSERT INTO public.photo (visit_id, manhole_id, storage_key)
    VALUES (vb, m, 'photos/original/2026/01/' || gen_random_uuid() || '.jpg');
    RAISE EXCEPTION '[10] anon が photo を登録できた';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE public.photo SET storage_key = storage_key WHERE visit_id = va;
    RAISE EXCEPTION '[10] anon が photo を更新できた';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  RAISE NOTICE 'verify-storage-key-integrity: 全項目合格';
END $$;
ROLLBACK;
