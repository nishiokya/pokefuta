-- CDN 経由で他人に渡った可能性があるログイン状態（セッション）を失効させる。
--
-- 2026-07-06〜11-29、ミドルウェアがトークン更新の Set-Cookie を書く静的ページ
-- （/upload・/upload/bulk・/design-manholes/new）を CloudFront が共有キャッシュし、
-- 同じ URL を丸ごと読み込んだ別の利用者にログイン状態が渡ることがあった（原因の修正は #512）。
-- アクセスログと監査ログを突き合わせ、「通行証が混ざったコピーが別の接続元に受け取られた」
-- 利用者を特定した。セッションには期限が無い（sessions_timebox / inactivity_timeout = 0）ので、
-- 渡ったセッションは受け取った側が使い続ければ今も有効でありうる。
--
-- 対象の指定:
-- - 公開リポジトリに auth UID を書かないため、auth UID（auth.sessions.user_id）の SHA-256 で指定する。
--   プロフィールの無い利用者は公開ID（app_user.id）を持たないので、公開IDでは指定できない
-- - 切るのは「最後に受け取られた日の終わり（UTC）より前に作られたセッション」だけ。
--   その後に作り直したセッションは安全なので残す。利用時刻を秒で残さないため日の終わりに切り上げている
--
-- auth.refresh_tokens と auth.mfa_amr_claims は auth.sessions への FK が ON DELETE CASCADE なので一緒に消える。
-- 消えた利用者は次に開いたときにログインし直しになる。投稿・プロフィールには触れない。
-- 流し直しても、締め切り後に作られたセッションは消さないので無害。
--
-- 適用前の確認（読み取りのみ。件数が PR に書いた見込みと大きく違えば止める）:
--   SELECT count(*) FROM auth.sessions s JOIN (VALUES …下と同じ… ) t(uid_sha256, cutoff)
--     ON encode(sha256(s.user_id::text::bytea), 'hex') = t.uid_sha256 WHERE s.created_at < t.cutoff::timestamptz;
--
-- 戻し方: 無い（失効したセッションは戻せない）。利用者がログインし直せば元どおり使える。
DO $$
DECLARE
  v_targets integer;
  v_matched_users integer;
  v_deleted integer;
BEGIN
  CREATE TEMP TABLE leaked_session_targets (uid_sha256 text PRIMARY KEY, cutoff timestamptz NOT NULL) ON COMMIT DROP;
  INSERT INTO leaked_session_targets (uid_sha256, cutoff) VALUES
    ('85940137c577e4852d5482791644c9137f45d0b5160783ebc0a97866261a8e31', '2026-07-13 00:00:00+00'),
    ('e445865aefd640833b942d38f528150bb37c426e1cd7297fe0b818dc9b32078e', '2026-07-20 00:00:00+00'),
    ('7e8cd1a6a9d809ca2362463c691da5877b359f6c65eb23aed00ceb5d23cbc17c', '2026-07-26 00:00:00+00'),
    ('3780c0412c6b63fc8df8e21e1c1c8e29d7e217deba5663b11a6d5584010b56d3', '2026-08-05 00:00:00+00'),
    ('a67dea19abb815a58bd43cb41513f2dbd20d3b2a43954dca6767f24aa77ee616', '2026-08-07 00:00:00+00'),
    ('30a2c57c00c02a72aae1ebff499ea4cbcb56515879d74e78caedc4b7d421dc3e', '2026-08-08 00:00:00+00'),
    ('fbee9cbc849d32e3318c24d1bac18700f3164ce05a10cea84cd5b0a36c1ae17f', '2026-08-12 00:00:00+00'),
    ('06e6fd61726607e6da75e63ee9f5a1fe9153e8be9b9c48fbdc63288ef7352015', '2026-09-06 00:00:00+00'),
    ('b6494d4a42f637a07413f3a47a45539c3ba16b7e95368a9ec9f92c3fc9b33f3c', '2026-09-11 00:00:00+00'),
    ('e608114018ccc6bb91254d10e21877a6afff37d56234f51a227b9071f5705f41', '2026-09-24 00:00:00+00'),
    ('e60df07672ac3eeab52bcef09177da45de602a2c84e81f3b66a03115807f6e5a', '2026-09-29 00:00:00+00'),
    ('6f8d4e78d14b8a4b5c57554caf3d21d112a27da73d18a0287963b10da0824928', '2026-10-02 00:00:00+00'),
    ('0a2846ed643ac5d5eb74f45a35dc76dd01c222cac6a3e902726686dbfc1fa481', '2026-10-05 00:00:00+00'),
    ('dbfd490de6d9ceab6b7e18cb45eb1c55b388b78fa48451729087ccded5ba6227', '2026-10-12 00:00:00+00'),
    ('9ea7a474f47114ed581b84b13f98d62dae74850546deb87ab17ad56e6e97c76e', '2026-10-17 00:00:00+00'),
    ('143e013f3364d9eeedbd5453d8f1b8d07558c3f193c288366ba821a1dbb27585', '2026-10-19 00:00:00+00'),
    ('d6f1d008a7283aa9c6a1015eb6ef8d77c12abb8fcef76420a11624d22768c107', '2026-10-26 00:00:00+00'),
    ('882dbc663bd1127750e9765d97a3f73e1eb4123c022003675758cd97d8e25446', '2026-10-28 00:00:00+00'),
    ('41e93986bd9b896bd63dcea3929a00d2af552245239ce9f6e01eb886e574a573', '2026-10-31 00:00:00+00'),
    ('4ab6714004318497c0ab34833b3a0be3807ba2c6c1b8c176774662feec7853ca', '2026-11-01 00:00:00+00'),
    ('5fb0d3afb8883428e7034393e85415056ebd7c081301b50674e9ca6fdea84584', '2026-11-02 00:00:00+00'),
    ('6a6a831a689777db5554d973fd46993f38daf0502f4fba8193d6b7e7c87768cf', '2026-11-07 00:00:00+00'),
    ('f038dd0f94ffcd9b99aa2c689017aa98df7b69621451fdb7b76da560802fb7e8', '2026-11-07 00:00:00+00'),
    ('a91cf2bd1764f632139ab59bf10627399a45e99bfb65e8a716519068b0889788', '2026-11-10 00:00:00+00'),
    ('e4478707febe9c98988d8ef74dc6ca095b325cd7fad96dd279c299644be12f8c', '2026-11-11 00:00:00+00'),
    ('bc12efb69f4e3e4081183a705eacc3cd7174ffd2a5fad35f2f4c319c97384d93', '2026-11-13 00:00:00+00'),
    ('9da775257d11262ddaf6704d952f2b28bb4fb8c79fd903243fe74987f450fbb7', '2026-11-15 00:00:00+00'),
    ('9b28af50272db9cfaef1fc7998a5abf6e2f5854643872a9e651b6edba17ac723', '2026-11-21 00:00:00+00'),
    ('82b19756fdf82be48080b95e52c16b66b45727f3c33b4b264636ccfaf50b143f', '2026-11-23 00:00:00+00'),
    ('1e439ccca51174d470a5d3f435678e4e83f7614589bcba532fb879fc7ac74677', '2026-11-23 00:00:00+00'),
    ('e2da24f89509b4024cd9efb21641389ee8830e10d210288fb90826f9f94a4855', '2026-11-26 00:00:00+00');
  SELECT count(*) INTO v_targets FROM leaked_session_targets;

  SELECT count(*) INTO v_matched_users
  FROM auth.users u
  JOIN leaked_session_targets t ON encode(sha256(u.id::text::bytea), 'hex') = t.uid_sha256;

  DELETE FROM auth.sessions s
  USING leaked_session_targets t
  WHERE encode(sha256(s.user_id::text::bytea), 'hex') = t.uid_sha256
    AND s.created_at < t.cutoff;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  RAISE NOTICE 'targets: %, matched users: %, deleted sessions: %', v_targets, v_matched_users, v_deleted;
END $$;
