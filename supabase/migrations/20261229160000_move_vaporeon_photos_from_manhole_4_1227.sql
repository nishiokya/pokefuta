-- manhole 4（指宿・ブースター）に残っていたシャワーズの写真を直す（1件は manhole 2 へ付け替え、2件は重複なので非公開）。
--
-- 2026-12-27。k11 の写真チェック（/manhole/4）で、manhole 4 の写真にシャワーズが4枚混ざっていると気づいた。
-- 形は 2026-10-11 の 20261011120000・20261011130000（同じ manhole 4 → 2 のシャワーズ）と同じ。
-- 2026-12-27 04:17 の DB バックアップと照らした。
--
--   付け替え 1件（visit と photo の両方の manhole_id を 4 → 2。公開のまま）
--     visit c9c10027…（photo 3534e8c8…、撮影 2026-06-19 07:53 JST）。manhole 2 に同じ写真は無い
--   非公開 2件（manhole 2 に同じ投稿者・同じ撮影時刻の公開の訪問がある。消さずに隠す）
--     visit 9fa20541…（photo a87e4ad4…）: 上の付け替えと同じ写真（file_size・shot_at が一致）の二重投稿
--     visit 0e871eb8…（photo f7170f8e…）: 20261011130000 で一度非公開にしたが、2026-10-12 に公開に戻っていた。
--       manhole 2 の visit 614f8247…（photo 3743c530…）と file_size・shot_at が一致
--   触らない 1件: visit a217e0f3…（photo 38af8e59…）は 20261011120000 で非公開にしたまま
--
-- どれも写真が1枚だけの訪問で、ひとこと・いいね・コメント・ブックマークは 0 件。
-- visit / photo に manhole_id を見るトリガは無い（photo の BEFORE トリガは採点の列だけ）。
-- 付け替える投稿者は manhole 4 にほかの公開の訪問があり、manhole 2 の訪問はまだ無い（スタンプ帳に 2 が増える）。
--
-- ユーザーは公開ID（app_user.id）で確かめ、auth UID はこのファイルに書かない。
-- 行の中身（投稿者・蓋・撮影時刻・写真が1枚だけ）が期待どおりのときだけ動く。すでに直っている行は数えるだけ。
-- どれか1件でも期待とも直った後とも違えば、全体を止める（何も書かない）。
--
-- ロールバック:
--   UPDATE public.visit SET manhole_id = 4 WHERE id = 'c9c10027-fd75-47ec-bcc8-170e36811d1c';
--   UPDATE public.photo SET manhole_id = 4 WHERE id = '3534e8c8-7058-4578-ac04-43eb3ecf927c';
--   UPDATE public.visit SET is_public = true WHERE id IN ('9fa20541-c73b-4aca-b755-2f0941128bc3', '0e871eb8-0ee0-44ed-8e1a-bc51d8b2df2a');
DO $$
DECLARE
  t record;
  v_uid uuid;
  v_moved integer := 0;
  v_hidden integer := 0;
  v_already integer := 0;
  v_n integer;
BEGIN
  -- 本番のデータを直すだけの作業。対象の訪問が1件も無い DB（ローカルの db reset など）では何もしない
  IF NOT EXISTS (SELECT 1 FROM public.visit WHERE id IN (
       'c9c10027-fd75-47ec-bcc8-170e36811d1c',
       '9fa20541-c73b-4aca-b755-2f0941128bc3',
       '0e871eb8-0ee0-44ed-8e1a-bc51d8b2df2a')) THEN
    RAISE NOTICE 'vaporeon on manhole 4 (1227): 対象の訪問が無い DB なので何もしない';
    RETURN;
  END IF;

  -- 付け替えを先に流す（2件目の非公開は、付け替えた後の manhole 2 の訪問を重複の相手にする）
  FOR t IN
    SELECT * FROM (VALUES
      -- 順, action, 投稿者の公開ID, visit, photo, 今の蓋, 正しい蓋, 撮影時刻, 重複の visit（非公開のときだけ）
      (1, 'move', 'af3ca13e-bb5d-4923-a87d-be927e63271e'::uuid, 'c9c10027-fd75-47ec-bcc8-170e36811d1c'::uuid, '3534e8c8-7058-4578-ac04-43eb3ecf927c'::uuid, 4, 2, '2026-06-18 22:53:45+00'::timestamptz, NULL::uuid),
      (2, 'hide', 'af3ca13e-bb5d-4923-a87d-be927e63271e'::uuid, '9fa20541-c73b-4aca-b755-2f0941128bc3'::uuid, 'a87e4ad4-78fb-4c53-a4ab-138f2bc70513'::uuid, 4, 2, '2026-06-18 22:53:45+00'::timestamptz, 'c9c10027-fd75-47ec-bcc8-170e36811d1c'::uuid),
      (3, 'hide', '6096691c-eeda-4e73-8401-a11274868ede'::uuid, '0e871eb8-0ee0-44ed-8e1a-bc51d8b2df2a'::uuid, 'f7170f8e-0d15-4827-9213-bc1d3c80c17b'::uuid, 4, 2, '2026-06-07 23:44:44+00'::timestamptz, '614f8247-82d5-4efa-a267-ad464ce70b95'::uuid)
    ) AS x(ord, action, user_public_id, visit_id, photo_id, from_id, to_id, shot_at, dup_visit_id)
    ORDER BY ord
  LOOP
    SELECT auth_uid INTO v_uid FROM public.app_user WHERE id = t.user_public_id;
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'app_user not found: %', t.user_public_id;
    END IF;
    -- 写真が1枚だけの訪問に限る（ほかの写真まで一緒に動かさない）
    SELECT count(*) INTO v_n FROM public.photo WHERE visit_id = t.visit_id;
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'visit % の写真が % 枚（1枚のはず）', t.visit_id, v_n;
    END IF;

    PERFORM 1 FROM public.visit WHERE id = t.visit_id FOR UPDATE;

    IF t.action = 'move' THEN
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

    ELSE
      -- 正しい蓋の側に、同じ投稿者・同じ撮影時刻の公開の訪問があるときだけ隠す
      IF NOT EXISTS (SELECT 1 FROM public.visit
                     WHERE id = t.dup_visit_id AND user_id = v_uid AND manhole_id = t.to_id
                       AND shot_at = t.shot_at AND is_public = true) THEN
        RAISE EXCEPTION '重複の visit % が期待と違う（隠さずに止める）', t.dup_visit_id;
      END IF;
      IF EXISTS (SELECT 1 FROM public.visit
                 WHERE id = t.visit_id AND user_id = v_uid AND manhole_id = t.from_id
                   AND shot_at = t.shot_at AND is_public = false) THEN
        v_already := v_already + 1;
        CONTINUE;
      END IF;

      UPDATE public.visit
      SET is_public = false,
          updated_at = now()
      WHERE id = t.visit_id
        AND user_id = v_uid
        AND manhole_id = t.from_id
        AND shot_at = t.shot_at
        AND is_public = true;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n <> 1 THEN
        RAISE EXCEPTION 'visit % が期待と違う（隠さずに止める）', t.visit_id;
      END IF;
      v_hidden := v_hidden + 1;
    END IF;
  END LOOP;

  RAISE NOTICE 'moved % visit+photo, hid % duplicate visit, % already fixed', v_moved, v_hidden, v_already;
END $$;
