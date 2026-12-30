-- 別のポケふた（492 四万十市）として登録された投稿 6 件を正しい蓋へ付け替える。
--
-- 2026-12-30。k11 のポケふた判定（manhole-ai Tools/pokefuta-id、/noloc）で、モデルの1位と登録の蓋が
-- 食い違った写真を人が目で見て「判定の1位が正しい」とした分のうち、本番で公開のまま直っていない分を
-- 2026-12-30 04:16 の DB バックアップと照らした。形は #540（20261223150000）の付け替えと同じ。
--
--   付け替え 6 件（どれも公開。visit と photo の両方の manhole_id を変える。公開・非公開は変えない）
--     492 → 201、492 → 202、492 → 288、492 → 289、492 → 31、492 → 435
--   6 件とも同じ投稿者が 2026-12-25 にまとめて投稿した、位置情報なしの写真。撮影は 11/12〜12/4 で、
--   北九州・下関・善通寺・宿毛の蓋。どれも写真が1枚だけの訪問で、いいね・コメントは 0 件。
--   正しい蓋の側に、同じ投稿者の訪問はまだ無い（重複にならない）。
--
--   触らない 1 件: 274 → 271 の 1 件は #540 で重複として非公開にしたが、投稿者が 12/29 に公開へ戻した。
--     投稿者が選んだものなので、もう一度は隠さない。
--
-- visit / photo に manhole_id を見るトリガは無い（photo_protect_quality_score は採点の列だけ）。
-- ユーザーは公開ID（app_user.id）で確かめ、auth UID はこのファイルに書かない。
-- 行の中身（投稿者・蓋・撮影時刻・写真が1枚だけ）が期待どおりのときだけ動く。すでに直っている行は数えるだけ。
-- どれか1件でも期待とも直った後とも違えば、全体を止める（何も書かない）。
--
-- ロールバック:
--   UPDATE public.visit SET manhole_id = 492 WHERE id IN (
--     'a9355043-8318-4993-ad6f-77d3646ca588', '73f807ee-4c0b-475b-af27-5f62d46a5281',
--     'b2d43dad-b010-48fe-8efe-d2ddef89e673', 'a1558919-fec9-4702-b355-15dfcc6c5bd5',
--     '6c261b4b-84c0-41ac-892e-22e5f211c1af', '959abac6-99c3-4aaf-ae2d-77345dc3adb2');
--   UPDATE public.photo SET manhole_id = 492 WHERE visit_id IN (<上の 6 件>);
DO $$
DECLARE
  t record;
  v_uid uuid;
  v_moved integer := 0;
  v_already integer := 0;
  v_n integer;
BEGIN
  -- 本番のデータを直すだけの作業。対象の訪問が1件も無い DB（ローカルの db reset など）では何もしない。
  -- 1件でもあれば、下の検査をすべて通す（一部だけ欠けているのは想定外なので止まる）
  IF NOT EXISTS (SELECT 1 FROM public.visit WHERE id IN (
       'a9355043-8318-4993-ad6f-77d3646ca588',
       '73f807ee-4c0b-475b-af27-5f62d46a5281',
       'b2d43dad-b010-48fe-8efe-d2ddef89e673',
       'a1558919-fec9-4702-b355-15dfcc6c5bd5',
       '6c261b4b-84c0-41ac-892e-22e5f211c1af',
       '959abac6-99c3-4aaf-ae2d-77345dc3adb2')) THEN
    RAISE NOTICE 'fix misfiled visits 1230: 対象の訪問が無い DB なので何もしない';
    RETURN;
  END IF;

  FOR t IN
    SELECT * FROM (VALUES
      -- 投稿者の公開ID, visit, photo, 今の蓋, 正しい蓋, 撮影時刻
      ('e77d6ba6-9102-4c25-92bc-c867ef2984fa'::uuid, 'a9355043-8318-4993-ad6f-77d3646ca588'::uuid, 'f0c0f2d3-713c-4338-844c-1bc760dbf714'::uuid, 492, 435, '2026-11-12 07:36:23+00'::timestamptz),
      ('e77d6ba6-9102-4c25-92bc-c867ef2984fa'::uuid, '73f807ee-4c0b-475b-af27-5f62d46a5281'::uuid, 'f2f8405c-07bf-4aa5-bd7a-5131df850702'::uuid, 492, 31, '2026-11-13 05:06:27+00'::timestamptz),
      ('e77d6ba6-9102-4c25-92bc-c867ef2984fa'::uuid, 'b2d43dad-b010-48fe-8efe-d2ddef89e673'::uuid, 'daa8c2dc-974f-4339-92c5-36dd0f82fe76'::uuid, 492, 289, '2026-12-04 01:18:10+00'::timestamptz),
      ('e77d6ba6-9102-4c25-92bc-c867ef2984fa'::uuid, 'a1558919-fec9-4702-b355-15dfcc6c5bd5'::uuid, '45af529e-e499-44c8-878e-07058562ac61'::uuid, 492, 288, '2026-12-04 01:55:32+00'::timestamptz),
      ('e77d6ba6-9102-4c25-92bc-c867ef2984fa'::uuid, '6c261b4b-84c0-41ac-892e-22e5f211c1af'::uuid, '8c369e4f-2d43-4ceb-ace7-6e4f42e7c34b'::uuid, 492, 202, '2026-12-04 03:38:29+00'::timestamptz),
      ('e77d6ba6-9102-4c25-92bc-c867ef2984fa'::uuid, '959abac6-99c3-4aaf-ae2d-77345dc3adb2'::uuid, 'c6622d21-4226-48fe-99c6-065bf2e05ba5'::uuid, 492, 201, '2026-12-04 04:27:26+00'::timestamptz)
    ) AS x(user_public_id, visit_id, photo_id, from_id, to_id, shot_at)
  LOOP
    SELECT auth_uid INTO v_uid FROM public.app_user WHERE id = t.user_public_id;
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'app_user not found: %', t.user_public_id;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.manhole WHERE id = t.to_id) THEN
      RAISE EXCEPTION 'manhole % が無い', t.to_id;
    END IF;
    -- 先に visit をロックする。photo の追加は外部キーで visit に FOR KEY SHARE を取るので、
    -- ここから終わりまで、この訪問に写真は足されない
    PERFORM 1 FROM public.visit WHERE id = t.visit_id FOR UPDATE;

    -- 写真が1枚だけの訪問に限る（ほかの写真まで一緒に動かさない）
    SELECT count(*) INTO v_n FROM public.photo WHERE visit_id = t.visit_id;
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'visit % の写真が % 枚（1枚のはず）', t.visit_id, v_n;
    END IF;

    IF EXISTS (SELECT 1 FROM public.visit AS v JOIN public.photo AS p ON p.visit_id = v.id
               WHERE v.id = t.visit_id AND p.id = t.photo_id AND v.user_id = v_uid
                 AND v.manhole_id = t.to_id AND p.manhole_id = t.to_id) THEN
      v_already := v_already + 1;
      CONTINUE;
    END IF;

    UPDATE public.visit
    SET manhole_id = t.to_id,
        updated_at = now()
    WHERE id = t.visit_id
      AND user_id = v_uid
      AND manhole_id = t.from_id
      AND shot_at = t.shot_at;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'visit % が期待と違う（付け替えずに止める）', t.visit_id;
    END IF;

    UPDATE public.photo
    SET manhole_id = t.to_id
    WHERE id = t.photo_id
      AND visit_id = t.visit_id
      AND manhole_id = t.from_id;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'photo % が期待と違う（付け替えずに止める）', t.photo_id;
    END IF;
    v_moved := v_moved + 1;
  END LOOP;

  RAISE NOTICE 'moved % visit+photo, % already fixed', v_moved, v_already;
END $$;
