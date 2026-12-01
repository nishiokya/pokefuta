-- 公式ポケふたから 50m 以内で確認待ち（needs_review）のまま止まっていたデザインマンホール投稿 41 件を公開する。
--
-- 50m 以内の投稿は、投稿者が「別のマンホールです」と確かめても needs_review になる（20260808000000）。
-- 公開へ切り替える画面も手順も無く、2026-08-14 の1件目から誰も見ていなかった。
-- 2026-12-01 に全 41 件を写真で見た（k11 写真チェックの /design-review、DB バックアップ 2026-12-01T0417+0900）。
-- 41 件とも近くの公式ポケふたとは別の蓋で、公式ポケふたそのものは無かった。
--
-- 公開されないので、同じ写真を公式ポケふたの訪問として出し直した投稿が 2 件ある（#28・#34）。
-- デザインマンホールとして公開すると同じ写真が二重に出るので、出し直した訪問は非公開にする
-- （消さない。投稿者本人には今までどおり見える。20261107120000 と同じ扱い）。
-- どちらの投稿者にも、同じ蓋の訪問がほかにあるので、スタンプ帳の制覇は変わらない。
--
-- 戻すとき:
--   UPDATE public.design_manhole SET status = 'needs_review' WHERE id IN (<下の 41 件>);
--   UPDATE public.visit SET is_public = true
--   WHERE id IN ('5dfc1205-2c41-442e-a295-4aead0e8539f', 'e3e24fe8-bccb-4b13-993d-3767745b6a8a');
DO $$
DECLARE
  v_n integer;
  v_published integer;
  t record;
BEGIN
  CREATE TEMP TABLE reviewed_design_manhole (id uuid PRIMARY KEY) ON COMMIT DROP;
  INSERT INTO reviewed_design_manhole (id) VALUES
    ('368ee488-845a-4571-bdd3-cb1392f6eb16'::uuid),
    ('33867880-bb6d-41e7-a475-6995cc7c40a5'::uuid),
    ('fbeba7e3-7e65-43a7-aa7c-4d4a35528536'::uuid),
    ('bcf338b0-576c-4506-b1ce-7d00aa8b0e7e'::uuid),
    ('ea905e95-4c75-4f64-9969-5a48a6b72df1'::uuid),
    ('50b970c6-9b90-4ead-a4df-c408c68bee45'::uuid),
    ('0fb7f285-7c32-445d-b0ae-18e786e81f55'::uuid),
    ('ba1fedc4-11ab-477d-96cd-d00c6a6f0b05'::uuid),
    ('73e41359-9c81-409d-b904-8680989c7e10'::uuid),
    ('44be8fe1-fa39-4b4f-a316-309809341511'::uuid),
    ('ea7fe693-76a2-40d0-ac85-86d3bbec6a1f'::uuid),
    ('d6c76496-b3fa-4003-b702-b921795d7cbd'::uuid),
    ('2f1cd373-7878-4a5a-9197-652ff10f00aa'::uuid),
    ('59351ad5-0df6-423e-9b43-d418b2e7662c'::uuid),
    ('50b5cdb4-735c-4895-bca2-780ebef8fdee'::uuid),
    ('4b16beb6-a93f-4386-a911-4d58d663ba7a'::uuid),
    ('25bca10b-b035-40fd-a199-0ff750104b0b'::uuid),
    ('9f0de1a8-6ccd-4f3e-91b0-edfda19d8220'::uuid),
    ('e1792bf1-4f1e-4017-a601-b9aea15ef3f1'::uuid),
    ('bf046357-6750-44e5-9c0b-cc12eb73f382'::uuid),
    ('e1afb344-fdda-499c-80f1-84b8d5d6c4b9'::uuid),
    ('1784df58-8213-497b-beb2-3c5a7caab560'::uuid),
    ('013cc864-9976-4c48-9e20-497f4075ac21'::uuid),
    ('7907e7b6-23c4-4020-98f9-7dc10962e75a'::uuid),
    ('633067bb-390b-4019-adae-4281f7b5f640'::uuid),
    ('274e241d-3103-4091-81d8-9516023a8d6c'::uuid),
    ('2b4c4ce5-ec30-45dd-8015-5146a34c1627'::uuid),
    ('94ec14f2-fb47-47d6-a5d7-4d91064d11de'::uuid),
    ('328f6414-9886-44ab-bc44-257ee2b6c2d5'::uuid),
    ('5f3ab57a-2996-4d6a-8b21-c70efa91754b'::uuid),
    ('66a93890-31bd-4c0e-bfa2-11155d285acf'::uuid),
    ('db3545a0-e8f1-4940-8d08-877e181ea666'::uuid),
    ('3a13be17-28b1-40dd-b104-416b37f6441a'::uuid),
    ('4679297d-7c39-4c70-afff-a442017fda77'::uuid),
    ('6f9dda5b-b171-421e-9f0b-d3fdab2b25fd'::uuid),
    ('8885af25-d888-4984-89cf-5b70bd72cbc2'::uuid),
    ('6d100449-dbfd-4923-bd9f-487bc81f69b8'::uuid),
    ('11916895-dce6-49bf-8035-77d6904077ac'::uuid),
    ('5fba3e71-44a8-45c1-832b-d7d692ff3986'::uuid),
    ('799b1e31-0b95-4a98-a7aa-a72d1c48b28f'::uuid),
    ('c5397b8a-64d2-4006-b6ad-a7283ca4d995'::uuid);

  -- 本番以外（ローカル・検証用）の DB には対象の投稿が無い。1件も無ければ何もしない（20261110100000 と同じ）
  IF NOT EXISTS (SELECT 1 FROM public.design_manhole d JOIN reviewed_design_manhole r ON r.id = d.id) THEN
    RAISE NOTICE '対象の design_manhole が無い（本番以外の DB）。何もしない';
    RETURN;
  END IF;

  -- 41 件がすべて確認待ちか公開済み（2回目の適用）であることを確かめてから動かす
  SELECT count(*) INTO v_n
  FROM public.design_manhole d JOIN reviewed_design_manhole r ON r.id = d.id
  WHERE d.status IN ('needs_review', 'published');
  IF v_n <> 41 THEN
    RAISE EXCEPTION '確認した 41 件のうち % 件しか見つからない（消された・非公開にされたものがある）。動かさずに止める', v_n;
  END IF;

  UPDATE public.design_manhole d
  SET status = 'published',
      updated_at = now()
  FROM reviewed_design_manhole r
  WHERE d.id = r.id
    AND d.status = 'needs_review';
  GET DIAGNOSTICS v_published = ROW_COUNT;

  -- 出し直した訪問: 同じ投稿者・同じ蓋・撮影時刻が写真の EXIF と 2 秒以内のものだけ隠す
  FOR t IN
    SELECT * FROM (VALUES
      ('5dfc1205-2c41-442e-a295-4aead0e8539f'::uuid, 'db3545a0-e8f1-4940-8d08-877e181ea666'::uuid, 28),
      ('e3e24fe8-bccb-4b13-993d-3767745b6a8a'::uuid, '66a93890-31bd-4c0e-bfa2-11155d285acf'::uuid, 34)
    ) AS m(visit_id, design_id, manhole_id)
  LOOP
    IF EXISTS (SELECT 1 FROM public.visit WHERE id = t.visit_id AND is_public = false) THEN
      CONTINUE;
    END IF;
    UPDATE public.visit v
    SET is_public = false,
        updated_at = now()
    FROM public.design_manhole d
    WHERE v.id = t.visit_id
      AND d.id = t.design_id
      AND d.status = 'published'
      AND v.user_id = d.created_by
      AND v.manhole_id = t.manhole_id
      AND d.nearby_official_manhole_id = t.manhole_id
      AND abs(extract(epoch FROM v.shot_at - (d.exif->>'DateTimeOriginal')::timestamptz)) <= 2
      AND v.is_public = true;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN
      RAISE EXCEPTION '出し直しの visit % が期待と違う（隠さずに止める）', t.visit_id;
    END IF;
  END LOOP;

  RAISE NOTICE 'published % design_manhole', v_published;
END;
$$;
