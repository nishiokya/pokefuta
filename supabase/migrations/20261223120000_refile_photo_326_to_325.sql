-- 326 に登録されていた 325 の写真 1 件を 325 へ付け替える。
--
-- 2026-12-23。k11 のポケふた判定（manhole-ai Tools/pokefuta-id、/noloc）で、位置情報なしの投稿
-- photo fefbf45b-48e8-4bb7-bcec-9c974ee33220 が「登録の蓋（326 シュバルゴ・ネギガナイト）が5位以内に無い」、
-- モデルの1位は 325 アマカジ・アマージョ（0.957）と出た。写真には「アマカジ アマージョ」の文字と図柄が写っていて、
-- 325 の蓋であることを人が目で確かめた。325（大街道駅前）と 326（松山総合公園 展望広場）は約 2.7km 離れている。
--
-- この写真は 326 の公開写真のうち rep_score がいちばん高く、写真館の 326 の表紙（丸い切り抜き）と、
-- 図鑑（data.pokefuta.com）の 326 の表紙・OGP になっていた。付け替えると 326 の表紙は次の写真に替わる。
--
--   付け替え（visit と photo の両方が manhole_id を持つので両方変える。公開・非公開は変えない）
--     326 → 325
--
-- 写真が1枚だけの訪問。ひとこと（visit.comment）は空、note はカメラ名と撮影日時の自動入力だけ。
-- いいね・コメント・ブックマーク・リアクションは 0 件。投稿者に 325 の訪問は無い（重複にならない）。
-- visit / photo に manhole_id を見るトリガは無い（photo_protect_quality_score は採点の列だけ）。
--
-- ユーザーは公開ID（app_user.id）で確かめ、auth UID はこのファイルに書かない。
-- 行の中身（投稿者・蓋・撮影時刻・写真が1枚だけ）が期待どおりのときだけ動く。すでに直っていれば何もしない。
-- 対象の訪問が無い DB（ローカルの db reset など）では何もしない。
--
-- ロールバック:
--   UPDATE public.visit SET manhole_id = 326 WHERE id = 'fc952ffc-fed8-4fb3-b746-5b4db123fe8a';
--   UPDATE public.photo SET manhole_id = 326 WHERE id = 'fefbf45b-48e8-4bb7-bcec-9c974ee33220';
DO $$
DECLARE
  c_user_public_id constant uuid := '4c3ca213-0c3e-433a-af55-41b3a109e5bd';
  c_visit_id constant uuid := 'fc952ffc-fed8-4fb3-b746-5b4db123fe8a';
  c_photo_id constant uuid := 'fefbf45b-48e8-4bb7-bcec-9c974ee33220';
  c_from_id constant integer := 326;
  c_to_id constant integer := 325;
  c_shot_at constant timestamptz := '2026-02-22 06:32:04+00';
  v_uid uuid;
  v_n integer;
BEGIN
  -- 本番のデータを直すだけの作業。対象の訪問が無い DB では何もしない
  IF NOT EXISTS (SELECT 1 FROM public.visit WHERE id = c_visit_id) THEN
    RAISE NOTICE 'refile photo 326 -> 325: 対象の訪問が無い DB なので何もしない';
    RETURN;
  END IF;

  SELECT auth_uid INTO v_uid FROM public.app_user WHERE id = c_user_public_id;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'app_user not found: %', c_user_public_id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.manhole WHERE id = c_to_id) THEN
    RAISE EXCEPTION 'manhole % が無い', c_to_id;
  END IF;

  -- 写真が1枚だけの訪問に限る（ほかの写真まで一緒に動かさない）
  SELECT count(*) INTO v_n FROM public.photo WHERE visit_id = c_visit_id;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'visit % の写真が % 枚（1枚のはず）', c_visit_id, v_n;
  END IF;

  PERFORM 1 FROM public.visit WHERE id = c_visit_id FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.visit AS v JOIN public.photo AS p ON p.visit_id = v.id
             WHERE v.id = c_visit_id AND p.id = c_photo_id AND v.user_id = v_uid
               AND v.manhole_id = c_to_id AND p.manhole_id = c_to_id) THEN
    RAISE NOTICE 'refile photo 326 -> 325: すでに直っている';
    RETURN;
  END IF;

  UPDATE public.visit
  SET manhole_id = c_to_id,
      updated_at = now()
  WHERE id = c_visit_id
    AND user_id = v_uid
    AND manhole_id = c_from_id
    AND shot_at = c_shot_at;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'visit % が期待と違う（付け替えずに止める）', c_visit_id;
  END IF;

  UPDATE public.photo
  SET manhole_id = c_to_id
  WHERE id = c_photo_id
    AND visit_id = c_visit_id
    AND manhole_id = c_from_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'photo % が期待と違う（付け替えずに止める）', c_photo_id;
  END IF;

  RAISE NOTICE 'refile photo 326 -> 325: moved 1 visit+photo';
END $$;
