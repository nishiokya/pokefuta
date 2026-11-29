-- CDN 経由で渡ったログイン状態で、別人の名義で保存された投稿を片付ける（削除 42 件・撮った人へ戻す 1 件）。
--
-- 2026-07〜11、ミドルウェアがトークン更新の Set-Cookie を書く静的ページを CloudFront が共有キャッシュし、
-- 投稿画面を読み込み直した利用者に別の利用者のログイン状態が渡った（原因の修正は #512、セッションの失効は #515）。
-- その間に撮った人が投稿した写真が、ログイン状態の持ち主（名義の人）の名義で保存された。
-- アクセスログ・監査ログ・投稿の照合で1件ずつ確かめたもの（判定の根拠は運営の調査ノート）。
--
-- このマイグレーションは「誰の写真も失われない」ものだけを扱う:
-- 削除: 撮った人が同じ写真（撮影時刻が秒まで同じ、または sha256 一致）を自分の名義でも投稿しているもの、
--       撮った人が同じ蓋を撮り直して自分の名義で投稿しているもの、同じ写真の重複。
-- 戻す: 撮った人が同じ写真を持っていないもの（1件）。撮った人の名義に付け替える。
-- 撮った人が特定できないもの（削除すると撮った人の写真が失われる）は扱わない。
--
-- ユーザーは公開ID（app_user.id）で指定し、auth UID はこのファイルに書かない。
-- 行の中身（visit の id・今の持ち主・manhole_id・shot_at）がすべて一致するときだけ動く。
-- すでに消えている・持ち主が変わっている場合は何もしない（流し直しても無害）。
-- photo / visit_like / visit_comment / visit_bookmark は visit への FK が ON DELETE CASCADE で一緒に消える
-- （いずれも 2026-11-29 時点で photo 各1件・ほか0件。app_user.avatar_photo_id からの参照も0件）。
-- R2 の写真の実体はこのマイグレーションでは消えない（参照が無くなるだけで公開はされない）。
--
-- 戻し方: 削除前の行は k11 の日次バックアップ（2026-11-29T0420+0900 以降の data.sql）に残っている。
-- 付け替えは、下の UPDATE の user_id を名義の人に戻せば元どおり。
DO $$
DECLARE
  v_deleted integer;
  v_moved integer;
BEGIN
  CREATE TEMP TABLE misattributed_visits (
    visit_id uuid PRIMARY KEY,
    owner_public_id uuid NOT NULL,
    manhole_id integer NOT NULL,
    shot_at timestamptz NOT NULL
  ) ON COMMIT DROP;
  INSERT INTO misattributed_visits (visit_id, owner_public_id, manhole_id, shot_at) VALUES
    ('859c6f45-c4e8-44b5-a66b-e4b6bca4a489', 'fd89d552-0e0b-4538-a828-73baa327a1ef', 33, '2026-09-21 00:35:49+00'),
    ('9314c1b2-bfdf-49f3-8a69-d380ceecde21', 'fd89d552-0e0b-4538-a828-73baa327a1ef', 38, '2026-09-21 01:04:44+00'),
    ('fc9260af-5c56-484b-80ff-a4fa9473190d', '02317868-f44d-4aee-b0ec-c8d75dbcf4a5', 313, '2026-10-16 04:43:58+00'),
    ('2350a6bc-9318-4c0e-9770-f8e504ae6d70', '02317868-f44d-4aee-b0ec-c8d75dbcf4a5', 311, '2026-10-16 05:10:33+00'),
    ('656bb259-a5a4-44fb-8030-7e2f60a7fd1e', '02317868-f44d-4aee-b0ec-c8d75dbcf4a5', 312, '2026-10-16 05:34:23+00'),
    ('10a0ee46-26da-46bc-9454-055a469c947b', '02317868-f44d-4aee-b0ec-c8d75dbcf4a5', 23, '2026-10-16 06:31:37+00'),
    ('a77218aa-59a7-4a54-b8fc-c82b026afa82', '02317868-f44d-4aee-b0ec-c8d75dbcf4a5', 314, '2026-10-16 06:40:05+00'),
    ('4d394da3-5c8b-4fb7-8074-1e51860908de', '02317868-f44d-4aee-b0ec-c8d75dbcf4a5', 291, '2026-10-12 01:36:49+00'),
    ('ecfb85a5-9d28-48f5-acaa-933b79bcd251', '02317868-f44d-4aee-b0ec-c8d75dbcf4a5', 290, '2026-10-12 01:41:05+00'),
    ('fb4b8b4b-d20b-46c4-9bf5-3da408605767', '02317868-f44d-4aee-b0ec-c8d75dbcf4a5', 289, '2026-10-12 02:12:04+00'),
    ('4dc2d132-1299-406b-b07b-5b84fcb0b410', 'fd7b41a0-d220-4143-bf95-3d6e7af39c91', 55, '2026-07-19 05:42:30+00'),
    ('33c277cb-2be0-41ec-96b2-b0b2f85ea32a', 'fd7b41a0-d220-4143-bf95-3d6e7af39c91', 425, '2026-08-10 05:19:22+00'),
    ('12ebe297-f3f9-485d-a2f4-ddc0f230b962', 'fd7b41a0-d220-4143-bf95-3d6e7af39c91', 425, '2026-08-10 05:19:22+00'),
    ('0cc76559-970f-46ad-beb1-80bc8b3e980e', 'fd7b41a0-d220-4143-bf95-3d6e7af39c91', 474, '2026-07-19 07:07:50+00'),
    ('c640c1d2-a3ef-41b0-9eb6-4351c695a575', '9397f628-705d-45f4-a935-b0f012627f7e', 6, '2024-05-07 03:51:46+00'),
    ('88e9b7dd-62ea-4a2a-80f3-51099392cdfb', '9397f628-705d-45f4-a935-b0f012627f7e', 9, '2024-05-07 03:54:57+00'),
    ('a5e2b594-f8dd-408b-bf2c-016c58ca6f2d', '9397f628-705d-45f4-a935-b0f012627f7e', 8, '2024-05-07 04:12:09+00'),
    ('d385f555-17d9-470f-ad78-8f65cf9c9ed0', '9397f628-705d-45f4-a935-b0f012627f7e', 2, '2024-05-07 04:26:55+00'),
    ('88a8fecf-9be8-465e-9a08-68a7dc9bc077', '9397f628-705d-45f4-a935-b0f012627f7e', 4, '2024-05-07 04:30:02+00'),
    ('830bc5d9-c133-4d5d-823c-ec95a0153b73', '9397f628-705d-45f4-a935-b0f012627f7e', 5, '2024-05-07 04:45:00+00'),
    ('94c68327-479b-49e2-8566-9d5df15d2473', '9397f628-705d-45f4-a935-b0f012627f7e', 7, '2024-05-07 04:58:48+00'),
    ('2b41aec9-bc6c-4467-bbd0-52a1e464c1a6', '9397f628-705d-45f4-a935-b0f012627f7e', 3, '2024-05-07 05:09:12+00'),
    ('14bb7404-c1e1-47cd-b7c8-d5f0c4a8ed91', '734b3fe0-d4f3-46ef-b9c1-7121cd8fbe0c', 173, '2026-10-28 22:57:20+00'),
    ('3a140d87-74b2-486d-9e7f-b180194099a5', '734b3fe0-d4f3-46ef-b9c1-7121cd8fbe0c', 313, '2026-10-29 05:37:18+00'),
    ('0e1cf788-8e69-466a-a71e-c3f8dafbfe27', '734b3fe0-d4f3-46ef-b9c1-7121cd8fbe0c', 23, '2026-10-30 02:22:02+00'),
    ('d995c31a-2eb4-4913-b926-239080c77200', '734b3fe0-d4f3-46ef-b9c1-7121cd8fbe0c', 312, '2026-10-30 04:57:30+00'),
    ('f971d709-ffbf-4025-8e8a-c9c82b2b9c75', '734b3fe0-d4f3-46ef-b9c1-7121cd8fbe0c', 314, '2026-10-30 03:00:31+00'),
    ('753d7839-b75e-4304-9c19-fe6c97335584', 'adffb6b1-88bb-44ab-9a73-bd89ebb5c265', 129, '2025-09-21 06:30:42+00'),
    ('f0249330-ecc8-4c59-9c4b-4d42410b13c0', 'adffb6b1-88bb-44ab-9a73-bd89ebb5c265', 120, '2025-09-21 07:25:32+00'),
    ('6baab323-3156-4018-befb-2617224fe0b1', 'adffb6b1-88bb-44ab-9a73-bd89ebb5c265', 405, '2025-09-27 09:27:16+00'),
    ('b0f3a83c-c49e-427f-9e16-1bea925c03e2', 'adffb6b1-88bb-44ab-9a73-bd89ebb5c265', 386, '2025-09-27 12:36:33+00'),
    ('84c5345f-b9ee-47df-a08a-c409b4e31cfc', 'adffb6b1-88bb-44ab-9a73-bd89ebb5c265', 310, '2025-09-27 22:47:40+00'),
    ('975ca112-318f-4bd3-97e3-ec5b7fa3f3b1', 'adffb6b1-88bb-44ab-9a73-bd89ebb5c265', 385, '2025-09-27 23:51:40+00'),
    ('ef2f9a96-a492-4622-ad7a-c30bc38efee5', 'adffb6b1-88bb-44ab-9a73-bd89ebb5c265', 350, '2025-09-28 10:17:08+00'),
    ('6fd782d5-f101-40be-9230-1a9061bdbca4', 'adffb6b1-88bb-44ab-9a73-bd89ebb5c265', 281, '2025-10-19 03:38:24+00'),
    ('5eb65b5b-d99a-4744-9985-ec7b10e9019b', 'adffb6b1-88bb-44ab-9a73-bd89ebb5c265', 282, '2025-10-19 04:02:03+00'),
    ('3d06f699-46dc-47e9-93ba-ec29d0f41ba9', 'adffb6b1-88bb-44ab-9a73-bd89ebb5c265', 273, '2025-11-14 01:43:54+00'),
    ('f34465d1-1d93-481c-8989-d88d59fd02cc', 'adffb6b1-88bb-44ab-9a73-bd89ebb5c265', 274, '2025-11-14 02:11:39+00'),
    ('4715a371-1d82-45f9-b220-78dbb69e0798', 'adffb6b1-88bb-44ab-9a73-bd89ebb5c265', 271, '2025-11-14 02:39:30+00'),
    ('4b37fb9f-7c5c-496d-b59c-c0f00cabb2b8', '6423b4bb-1536-48e8-bec0-48318afa6c28', 3, '2026-11-08 23:49:00+00'),
    ('2cb36229-f0b0-4119-b3b5-eabb7f573773', '8e0187dd-1544-4aa4-a13d-afe23d6b5000', 282, '2025-06-10 02:15:23+00'),
    ('156df476-6445-4079-814c-873b93e826b7', '8e0187dd-1544-4aa4-a13d-afe23d6b5000', 281, '2025-06-10 03:17:01+00');

  DELETE FROM public.visit v
  USING misattributed_visits t
  JOIN public.app_user au ON au.id = t.owner_public_id
  WHERE v.id = t.visit_id
    AND v.user_id = au.auth_uid
    AND v.manhole_id = t.manhole_id
    AND v.shot_at = t.shot_at;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  -- 撮った人（公開ID d8fa045e-4c12-49ea-82ed-a56c6f5319f8）へ戻す
  UPDATE public.visit v
  SET user_id = (SELECT auth_uid FROM public.app_user WHERE id = 'd8fa045e-4c12-49ea-82ed-a56c6f5319f8'),
      updated_at = now()
  WHERE v.id = '0a28ee23-3e44-46e4-aacb-0df1e46d15e7'
    AND v.user_id = (SELECT auth_uid FROM public.app_user WHERE id = '8e0187dd-1544-4aa4-a13d-afe23d6b5000')
    AND v.manhole_id = 281
    AND v.shot_at = '2025-06-10 03:17:01+00'
    AND EXISTS (SELECT 1 FROM public.app_user WHERE id = 'd8fa045e-4c12-49ea-82ed-a56c6f5319f8');
  GET DIAGNOSTICS v_moved = ROW_COUNT;

  RAISE NOTICE 'deleted % visit row(s), moved % visit row(s)', v_deleted, v_moved;
END $$;
