-- #518 で削除した投稿1件を、撮った人の名義でバックアップから戻す（公開）。
--
-- この投稿は、CDN 経由で渡ったログイン状態のせいで別の利用者（公開ID e6f84b4f…）の名義で保存されていた
-- （原因の修正は #512）。#518 では撮った人が特定できないとして削除したが、その後、アクセスログと
-- 監査ログの照合で撮った人を特定した（根拠は運営の調査ノート）。撮った人はプロフィールを作っておらず
-- （公開IDが無い）、自分の名義の投稿は1件も無い。
--
-- 撮った人は公開IDを持たないので、auth UID の SHA-256 で指定する（auth UID はこのファイルに書かない。#515 と同じ形）。
-- 投稿の id・写真の id・R2 のキーは削除前と同じ。写真の実体（R2）は削除していないので、そのまま表示される。
--
-- 公開リポジトリなので、次の値はこのファイルに書かず、別の値で戻す:
-- - 撮影位置（shot_location）: 撮った人の正確な位置。蓋の登録位置で代用する（撮影メモ上、蓋まで約3m）
-- - 撮影メモ（note）: 端末と正確な位置を含む本人向けのメモ。空で戻す
-- - 写真の EXIF: 空で戻す
-- 写真の採点（quality_* と ai_tags）は空で戻し、k11 の自動採点に付け直してもらう。
-- 公開・ひとこと（comment）・撮影時刻・投稿時刻は削除前と同じ。
--
-- 撮った人が見つからない・投稿がすでにある場合は何もしない（流し直しても無害）。
-- 戻し方: DELETE FROM public.visit WHERE id = 'cbcfca7d-db39-4fef-a93d-b585cb8c9cf4'（photo は CASCADE）。
DO $$
DECLARE
  v_uid uuid;
  v_visits integer;
  v_photos integer;
BEGIN
  SELECT u.id INTO v_uid
  FROM auth.users u
  WHERE encode(sha256(u.id::text::bytea), 'hex') = '50ea74b22c41c15e154e5765042f4b28b297a1e2266b994b2e942a57aadb2958';
  IF v_uid IS NULL THEN
    RAISE NOTICE 'photographer not found; nothing restored';
    RETURN;
  END IF;

  INSERT INTO public.visit (id, user_id, manhole_id, shot_location, shot_at, note, created_at, updated_at, is_public, comment, gift_until)
  SELECT 'cbcfca7d-db39-4fef-a93d-b585cb8c9cf4', v_uid, 34, m.location,
         '2026-09-28 03:23:24.484+00', NULL,
         '2026-09-28 03:23:26.713583+00', now(), true, '駐車場あり', NULL
  FROM public.manhole m
  WHERE m.id = 34
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_visits = ROW_COUNT;

  INSERT INTO public.photo (id, visit_id, manhole_id, storage_key, original_name, file_size, content_type, created_at)
  SELECT 'e755188f-7840-4697-bdd8-1e74d4faf45c', 'cbcfca7d-db39-4fef-a93d-b585cb8c9cf4', 34,
         'photos/original/2026/09/b31ccf87-f52d-454d-ba32-c89ccc811cb2.jpg', 'blob', 1383755, 'image/jpeg',
         '2026-09-28 03:23:26.917344+00'
  WHERE v_visits = 1
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_photos = ROW_COUNT;

  RAISE NOTICE 'restored % visit row(s), % photo row(s)', v_visits, v_photos;
END $$;
