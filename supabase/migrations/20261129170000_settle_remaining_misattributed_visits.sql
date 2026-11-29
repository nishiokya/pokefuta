-- CDN 経由で渡ったログイン状態で別人の名義で保存された投稿の残り7件を片付ける（撮った人へ戻す4件・削除3件）。
--
-- #517 の続き。#517 では撮った人が特定できない投稿を扱わなかったが、その後、撮影端末（EXIF の機種）・
-- 投稿の時刻・ログイン・撮影位置の照合で、7件中6件の撮った人を特定した（判定の根拠は運営の調査ノート）。
-- 名義の人（公開ID 2b71e3ab…・e6f84b4f…）は、どちらも自分では1件も投稿していないアカウントで、
-- この7件を片付けると投稿0件になる（名義の人に失われるものは無い）。
--
-- 戻す: 撮った人が同じ写真を持っていないもの（4件）。公開・非公開の設定はそのまま。
-- 削除: 同じ写真の重複（1件）、撮った人が同じ蓋を撮り直して自分の名義で投稿しているもの（1件）、
--       撮った人が特定できず、名義の人が混入した投稿しか持っていないもの（1件）。
--
-- ユーザーは公開ID（app_user.id）で指定し、auth UID はこのファイルに書かない。
-- 行の中身（visit の id・今の持ち主・manhole_id・shot_at）がすべて一致するときだけ動く（流し直しても無害）。
-- photo / visit_like / visit_comment / visit_bookmark は visit への FK が ON DELETE CASCADE
-- （2026-11-29 時点で photo 各1件・ほか0件）。R2 の写真の実体は消えない。
--
-- 戻し方: 削除前の行は k11 の日次バックアップ（2026-11-29T0420+0900 以降）に残っている。
-- 付け替えは、UPDATE の user_id を名義の人に戻せば元どおり。
DO $$
DECLARE
  v_moved integer := 0;
  v_deleted integer;
BEGIN
  CREATE TEMP TABLE remaining_moves (
    visit_id uuid PRIMARY KEY,
    owner_public_id uuid NOT NULL,
    taker_public_id uuid NOT NULL,
    manhole_id integer NOT NULL,
    shot_at timestamptz NOT NULL
  ) ON COMMIT DROP;
  INSERT INTO remaining_moves (visit_id, owner_public_id, taker_public_id, manhole_id, shot_at) VALUES
    ('2824deb9-1dda-417d-94ce-44dad63dbda8', '2b71e3ab-ec61-4d71-9c37-b477318ded34', '79e66820-b506-4ef9-ab90-605cb6e68676', 152, '2026-05-03 05:43:03+00'),
    ('ecf17cc0-e417-41e5-b0de-2c9feb4fd4ec', '2b71e3ab-ec61-4d71-9c37-b477318ded34', '79e66820-b506-4ef9-ab90-605cb6e68676', 366, '2026-11-14 03:33:45+00'),
    ('defc507a-540f-4e41-89d9-cb870063ee94', '2b71e3ab-ec61-4d71-9c37-b477318ded34', '79e66820-b506-4ef9-ab90-605cb6e68676', 325, '2025-01-10 01:26:40+00'),
    ('aed5168f-e0a2-49e7-bdde-d88aa9562af7', '2b71e3ab-ec61-4d71-9c37-b477318ded34', '997e9899-73d1-4f72-8534-b1cc5cba4c55', 406, '2026-11-14 02:34:38+00');

  UPDATE public.visit v
  SET user_id = tk.auth_uid,
      updated_at = now()
  FROM remaining_moves t
  JOIN public.app_user ow ON ow.id = t.owner_public_id
  JOIN public.app_user tk ON tk.id = t.taker_public_id
  WHERE v.id = t.visit_id
    AND v.user_id = ow.auth_uid
    AND v.manhole_id = t.manhole_id
    AND v.shot_at = t.shot_at;
  GET DIAGNOSTICS v_moved = ROW_COUNT;

  CREATE TEMP TABLE remaining_deletes (
    visit_id uuid PRIMARY KEY,
    owner_public_id uuid NOT NULL,
    manhole_id integer NOT NULL,
    shot_at timestamptz NOT NULL
  ) ON COMMIT DROP;
  INSERT INTO remaining_deletes (visit_id, owner_public_id, manhole_id, shot_at) VALUES
    ('f3333584-5ff9-476a-ad81-1c685a96233a', '2b71e3ab-ec61-4d71-9c37-b477318ded34', 152, '2026-05-03 05:43:03+00'),
    ('4470f885-c8dd-4bfe-8ca7-ec0e2379871b', 'e6f84b4f-a52e-4278-abc1-230fef0e0ba1', 72, '2026-09-28 03:34:00.912+00'),
    ('cbcfca7d-db39-4fef-a93d-b585cb8c9cf4', 'e6f84b4f-a52e-4278-abc1-230fef0e0ba1', 34, '2026-09-28 03:23:24.484+00');

  DELETE FROM public.visit v
  USING remaining_deletes t
  JOIN public.app_user au ON au.id = t.owner_public_id
  WHERE v.id = t.visit_id
    AND v.user_id = au.auth_uid
    AND v.manhole_id = t.manhole_id
    AND v.shot_at = t.shot_at;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RAISE NOTICE 'moved % visit row(s), deleted % visit row(s)', v_moved, v_deleted;
END $$;
