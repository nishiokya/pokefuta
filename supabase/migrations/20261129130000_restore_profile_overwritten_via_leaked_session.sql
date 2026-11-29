-- 他人のログイン状態で上書きされたプロフィールを、上書き前の状態に戻す。
--
-- 2026-10-16、CDN 経由でログイン状態が別の利用者に渡り（原因の修正は #512）、
-- 受け取った利用者が自分の初期設定のつもりで、名義の人のプロフィールに
-- 自己紹介・ポケモンGO のフレンドコード（受け取った利用者本人のもの）・公開設定を保存した。
-- 表示名は名義の人が自分で戻しているが、この3項目が残っており、名義の人が撮りたての写真を
-- 投稿すると、受け取った利用者のフレンドコードがギフトとして公開される
-- （src/app/api/image-upload/route.ts の自動ギフト）。
--
-- 公開リポジトリなので、自己紹介の文面とフレンドコードはこのファイルに書かない。
-- 公開ID（app_user.id）で指定し、今の値の SHA-256 が上書きされたときの値と一致するときだけ戻す。
-- 名義の人が自分で書き直していれば、何もしない（流し直しても無害）。
-- 上書き前の状態: bio = NULL、pokemon_go_friend_code = NULL、pokemon_go_friend_open = false
-- （CHECK app_user_pokemon_go_friend_open_needs_code があるので、コードと公開設定は同じ UPDATE で戻す）。
--
-- 戻し方: 上書きされた値は k11 の日次バックアップ（2026-10-17 以降の data.sql）に残っている。
DO $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.app_user
  SET bio = NULL,
      pokemon_go_friend_code = NULL,
      pokemon_go_friend_open = false,
      updated_at = now()
  WHERE id = '02317868-f44d-4aee-b0ec-c8d75dbcf4a5'
    AND encode(sha256(convert_to(bio, 'UTF8')), 'hex') = 'ab6d2c8dba48fd877cd7f0c1d3ac9134f11ea5ed8c18ea28514acbb41f289df8'
    AND encode(sha256(convert_to(pokemon_go_friend_code, 'UTF8')), 'hex') = 'ea074d05c76671590ef19077cc3116970b14d710a659257e698c587ef169682e';
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  RAISE NOTICE 'restored % profile row(s)', v_updated;
END $$;
