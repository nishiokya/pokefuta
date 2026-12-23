-- 別のポケふたとして登録された投稿 48 件を直す（30 件は正しい蓋へ付け替え、18 件は重複なので非公開）。
--
-- 2026-12-23。k11 のポケふた判定（manhole-ai Tools/pokefuta-id、/noloc）で、モデルの1位と登録の蓋が
-- 食い違った写真を人が目で見て「判定の1位が正しい」とした 84 件のうち、本番でまだ直っていない 68 件を
-- 2026-12-23 22:02 の DB バックアップと照らした。形は #442（20261107120000）と同じ。
-- 68 件はすべて位置情報なしの投稿。どれも写真が1枚だけの訪問で、いいね・コメント・ブックマークは 0 件。
--
--   付け替え 30 件（公開 26・非公開 4。visit と photo の両方の manhole_id を変える。公開・非公開は変えない）
--     167 → 168、206 → 204、206 → 205、206 → 207、206 → 209、259 → 136、270 → 269、292 → 415、342 → 382、347 → 348、363 → 28、363 → 29、363 → 30、363 → 31、363 → 32、363 → 33、363 → 34、363 → 35、363 → 35、363 → 38、363 → 38、363 → 40、363 → 40、363 → 41、363 → 42、363 → 42、363 → 97、385 → 243、385 → 414、431 → 355
--   非公開 18 件（正しい蓋に同じ投稿者・同じ撮影時刻の公開の訪問が既にある。消さずに隠す）
--     28 → 30、149 → 150、149 → 151、164 → 114、205 → 327、205 → 328、205 → 329、207 → 206、210 → 206、210 → 208、274 → 271、301 → 204、338 → 421、347 → 349、347 → 350、347 → 351、349 → 351、414 → 243
--     うち 149 の 2 件（07fae5fa・4d312f93）は #442 で一度非公開にしたが、公開に戻っていた
--   触らない 20 件: 19 件はすでに非公開で正しい蓋に同じ写真が公開である（#442 と同じく残す）、
--     1 件は両方とも非公開の重複
--
-- ひとこと（visit.comment）があるのは付け替えの 3 件と非公開の 1 件で、どちらも消さない。
-- visit / photo に manhole_id を見るトリガは無い（photo_protect_quality_score は採点の列だけ）。
--
-- ユーザーは公開ID（app_user.id）で確かめ、auth UID はこのファイルに書かない。
-- 行の中身（投稿者・蓋・撮影時刻・写真が1枚だけ）が期待どおりのときだけ動く。すでに直っている行は数えるだけ。
-- どれか1件でも期待とも直った後とも違えば、全体を止める（何も書かない）。
--
-- ロールバック:
--   UPDATE public.visit SET manhole_id = m.from_id FROM (VALUES
--     ('b54ec35d-7a93-49bc-be21-c553182addbf'::uuid, 167),
--     ('c10ae9c5-1f94-44b1-9d83-1795c0b5055b'::uuid, 206),
--     ('5cc9c384-1124-4249-a62f-a2d3cb077541'::uuid, 206),
--     ('6e8a591b-7b63-495c-9b80-561ef303ee0b'::uuid, 206),
--     ('da61c2ab-5a30-4e38-abe8-9cfb3bd54782'::uuid, 206),
--     ('2cfaf06a-bde7-4ef4-8e06-d35b7a6a2363'::uuid, 259),
--     ('5c281153-dc3d-48c6-a284-3450f729345b'::uuid, 270),
--     ('8cde1a5f-9b65-4c5e-951c-c49ec4400dd0'::uuid, 292),
--     ('151fbf86-eabe-4753-aabb-6d99a4306891'::uuid, 342),
--     ('e87ea5c0-1105-436b-9c21-ce00079dec05'::uuid, 347),
--     ('19887f78-727d-4bca-87af-5cc8416e5189'::uuid, 363),
--     ('3fd9d9c1-7738-43db-8ad7-3f31b3bc5075'::uuid, 363),
--     ('27ef790b-16b5-4614-af0c-eaf6d46e8775'::uuid, 363),
--     ('05ab4f2b-57f7-47a1-8c17-7dd30329dfa2'::uuid, 363),
--     ('9f8983b5-bbe5-4692-a240-de3cf5903d6e'::uuid, 363),
--     ('7c25e2b9-ad64-4363-ae73-02ef227c7624'::uuid, 363),
--     ('5cdde94f-1568-4383-9769-3e92b0e7fa37'::uuid, 363),
--     ('7f412e63-f87f-412e-a1a0-5c203fc660a4'::uuid, 363),
--     ('70117728-d7c2-4ade-8ccd-ef2f9f236113'::uuid, 363),
--     ('bd717f0b-9e1c-47e2-b2c1-91a751e223fd'::uuid, 363),
--     ('3af740ed-f765-4a8b-8e27-311fd4322876'::uuid, 363),
--     ('ac97154f-6c68-43db-a5aa-cbd4c53a577b'::uuid, 363),
--     ('fd6adedb-8f84-498a-8391-0362a9a9ef7a'::uuid, 363),
--     ('940dbb7a-6971-4317-a21b-c4271680abae'::uuid, 363),
--     ('4dd76c0e-c755-46fc-95b6-f545bb1de646'::uuid, 363),
--     ('45e70db8-b8ba-42eb-b63a-ce20ab5c06f3'::uuid, 363),
--     ('e4d7ec7c-5337-42f8-9aa5-dea8bd206bc3'::uuid, 363),
--     ('940f78e7-6642-4bb4-abd6-31ed98f761e0'::uuid, 385),
--     ('c6297676-217a-4243-9945-cc927f0b1542'::uuid, 385),
--     ('022217a3-c599-45ba-b3b2-82721cc6518b'::uuid, 431)
--   ) AS m(visit_id, from_id) WHERE visit.id = m.visit_id;
--   UPDATE public.photo SET manhole_id = v.manhole_id FROM public.visit AS v
--   WHERE photo.visit_id = v.id AND v.id IN (<上の 30 件>);
--   UPDATE public.visit SET is_public = true WHERE id IN ('e2c8dae6-574b-4b06-9d83-7ff7b8fe08d5', '680612f1-f7c9-467b-963e-c1673003e46e', '3c1b05ab-7b96-49c1-bf77-2c62c1783fa2', '461d8933-7f43-4f40-b853-006e1f90e91f', 'a572476f-82ee-4a81-9e18-e2177426efd0', 'ccb1d84e-495d-49a3-8a01-5c133412dfe7', '70fb40da-fd48-4045-9c88-b8635196ee20', 'e05ddf54-45e9-4c62-b0d0-ddea8283ea86', 'fc9c825c-b78e-4b62-a9f2-4d9ed225e9e6', 'e726b169-c197-4624-9a81-a2594cf5d3ed', '53441f99-4d24-48b5-92d4-2fec03db5569', '0bf56484-42ad-4467-bd46-1f35de8b1698', '0d352d19-8255-4088-8804-e6004fe33b98', '8bedd002-9e0a-4037-bc96-55f8e8e98421', '7b2f97cc-7797-4096-810c-9748ad61be2f', 'bc615f35-d43e-4404-8e9f-a4abe3a74915', '88f427ae-9e11-4c25-8646-2f2b3d956871', '866430ff-9fe2-4545-88b7-b8c88b1a1993');
DO $$
DECLARE
  t record;
  v_uid uuid;
  v_moved integer := 0;
  v_hidden integer := 0;
  v_already integer := 0;
  v_n integer;
BEGIN
  -- 本番のデータを直すだけの作業。対象の訪問が1件も無い DB（ローカルの db reset など）では何もしない。
  -- 1件でもあれば、下の検査をすべて通す（一部だけ欠けているのは想定外なので止まる）
  IF NOT EXISTS (SELECT 1 FROM public.visit WHERE id IN (
       'b54ec35d-7a93-49bc-be21-c553182addbf',
       'c10ae9c5-1f94-44b1-9d83-1795c0b5055b',
       '5cc9c384-1124-4249-a62f-a2d3cb077541',
       '6e8a591b-7b63-495c-9b80-561ef303ee0b',
       'da61c2ab-5a30-4e38-abe8-9cfb3bd54782',
       '2cfaf06a-bde7-4ef4-8e06-d35b7a6a2363',
       '5c281153-dc3d-48c6-a284-3450f729345b',
       '8cde1a5f-9b65-4c5e-951c-c49ec4400dd0',
       '151fbf86-eabe-4753-aabb-6d99a4306891',
       'e87ea5c0-1105-436b-9c21-ce00079dec05',
       '19887f78-727d-4bca-87af-5cc8416e5189',
       '3fd9d9c1-7738-43db-8ad7-3f31b3bc5075',
       '27ef790b-16b5-4614-af0c-eaf6d46e8775',
       '05ab4f2b-57f7-47a1-8c17-7dd30329dfa2',
       '9f8983b5-bbe5-4692-a240-de3cf5903d6e',
       '7c25e2b9-ad64-4363-ae73-02ef227c7624',
       '5cdde94f-1568-4383-9769-3e92b0e7fa37',
       '7f412e63-f87f-412e-a1a0-5c203fc660a4',
       '70117728-d7c2-4ade-8ccd-ef2f9f236113',
       'bd717f0b-9e1c-47e2-b2c1-91a751e223fd',
       '3af740ed-f765-4a8b-8e27-311fd4322876',
       'ac97154f-6c68-43db-a5aa-cbd4c53a577b',
       'fd6adedb-8f84-498a-8391-0362a9a9ef7a',
       '940dbb7a-6971-4317-a21b-c4271680abae',
       '4dd76c0e-c755-46fc-95b6-f545bb1de646',
       '45e70db8-b8ba-42eb-b63a-ce20ab5c06f3',
       'e4d7ec7c-5337-42f8-9aa5-dea8bd206bc3',
       '940f78e7-6642-4bb4-abd6-31ed98f761e0',
       'c6297676-217a-4243-9945-cc927f0b1542',
       '022217a3-c599-45ba-b3b2-82721cc6518b',
       'e2c8dae6-574b-4b06-9d83-7ff7b8fe08d5',
       '680612f1-f7c9-467b-963e-c1673003e46e',
       '3c1b05ab-7b96-49c1-bf77-2c62c1783fa2',
       '461d8933-7f43-4f40-b853-006e1f90e91f',
       'a572476f-82ee-4a81-9e18-e2177426efd0',
       'ccb1d84e-495d-49a3-8a01-5c133412dfe7',
       '70fb40da-fd48-4045-9c88-b8635196ee20',
       'e05ddf54-45e9-4c62-b0d0-ddea8283ea86',
       'fc9c825c-b78e-4b62-a9f2-4d9ed225e9e6',
       'e726b169-c197-4624-9a81-a2594cf5d3ed',
       '53441f99-4d24-48b5-92d4-2fec03db5569',
       '0bf56484-42ad-4467-bd46-1f35de8b1698',
       '0d352d19-8255-4088-8804-e6004fe33b98',
       '8bedd002-9e0a-4037-bc96-55f8e8e98421',
       '7b2f97cc-7797-4096-810c-9748ad61be2f',
       'bc615f35-d43e-4404-8e9f-a4abe3a74915',
       '88f427ae-9e11-4c25-8646-2f2b3d956871',
       '866430ff-9fe2-4545-88b7-b8c88b1a1993')) THEN
    RAISE NOTICE 'fix misfiled visits 1223: 対象の訪問が無い DB なので何もしない';
    RETURN;
  END IF;

  FOR t IN
    SELECT * FROM (VALUES
      -- action, 投稿者の公開ID, visit, photo, 今の蓋, 正しい蓋, 撮影時刻, 重複の visit（非公開のときだけ）
      ('move', 'bb00bfe3-700b-48b1-a28e-b3ae48ec3e74'::uuid, 'b54ec35d-7a93-49bc-be21-c553182addbf'::uuid, '041e3a63-ab53-4fd5-adca-71a0aca71daa'::uuid, 167, 168, '2026-11-22 00:49:55+00'::timestamptz, NULL::uuid),
      ('move', '2cfe3762-79b1-46ae-af1e-0d9083578c51'::uuid, 'c10ae9c5-1f94-44b1-9d83-1795c0b5055b'::uuid, '3a31966a-bf1c-4fd6-ab67-eed5c3aa1f2a'::uuid, 206, 204, '2026-11-23 17:50:18.933+00'::timestamptz, NULL::uuid),
      ('move', '2cfe3762-79b1-46ae-af1e-0d9083578c51'::uuid, '5cc9c384-1124-4249-a62f-a2d3cb077541'::uuid, '38b473a3-956f-4f66-bbc1-3bbfcd11c6c2'::uuid, 206, 205, '2026-11-23 17:49:52.449+00'::timestamptz, NULL::uuid),
      ('move', '2cfe3762-79b1-46ae-af1e-0d9083578c51'::uuid, '6e8a591b-7b63-495c-9b80-561ef303ee0b'::uuid, 'a121b2c1-a0b6-4039-9ef8-86ed65e1a5d4'::uuid, 206, 207, '2026-11-23 17:49:10.55+00'::timestamptz, NULL::uuid),
      ('move', '2cfe3762-79b1-46ae-af1e-0d9083578c51'::uuid, 'da61c2ab-5a30-4e38-abe8-9cfb3bd54782'::uuid, 'f3785969-65b1-4df7-abcd-a087e5841d79'::uuid, 206, 209, '2026-11-23 17:49:29.074+00'::timestamptz, NULL::uuid),
      ('move', '4a47eeca-ffac-4893-ac46-ff4610b7eb9b'::uuid, '2cfaf06a-bde7-4ef4-8e06-d35b7a6a2363'::uuid, '1548c6ad-7042-46c1-b409-709b06caf438'::uuid, 259, 136, '2022-06-02 08:54:19+00'::timestamptz, NULL::uuid),
      ('move', 'bad9c24b-0644-4438-82cb-fcfb6d8ad11c'::uuid, '5c281153-dc3d-48c6-a284-3450f729345b'::uuid, 'f4a2c5c4-ea16-496a-9547-b3c76508c216'::uuid, 270, 269, '2023-10-21 05:01:49+00'::timestamptz, NULL::uuid),
      ('move', '3bc750e4-0da9-49d9-98b7-449345696cf7'::uuid, '8cde1a5f-9b65-4c5e-951c-c49ec4400dd0'::uuid, 'd5a4ade1-a1c1-42a7-9380-9faa44d72269'::uuid, 292, 415, '2026-11-14 05:09:45+00'::timestamptz, NULL::uuid),
      ('move', '9c29cdc5-112b-4ec9-b758-fbc9b751c5b8'::uuid, '151fbf86-eabe-4753-aabb-6d99a4306891'::uuid, '4e9e12d1-4b0d-4a31-b9ab-08bef0a1495e'::uuid, 342, 382, '2025-07-14 08:20:09+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, 'e87ea5c0-1105-436b-9c21-ce00079dec05'::uuid, '9b50f8e7-af25-40de-a8d2-d70015206161'::uuid, 347, 348, '2025-12-20 11:28:32+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '19887f78-727d-4bca-87af-5cc8416e5189'::uuid, '6784802f-bb03-4d9f-9951-0e3c4ec54cc1'::uuid, 363, 28, '2026-12-10 22:53:57+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '3fd9d9c1-7738-43db-8ad7-3f31b3bc5075'::uuid, 'ceca46fa-98b0-4082-be75-689f49e5679c'::uuid, 363, 29, '2026-12-11 08:09:35+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '27ef790b-16b5-4614-af0c-eaf6d46e8775'::uuid, '89e27328-e982-4efb-acad-01bb8958ebdb'::uuid, 363, 30, '2026-12-11 07:01:59+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '05ab4f2b-57f7-47a1-8c17-7dd30329dfa2'::uuid, '99aae10f-fc18-4bde-aca2-3a38685d41e0'::uuid, 363, 31, '2026-12-11 04:32:38+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '9f8983b5-bbe5-4692-a240-de3cf5903d6e'::uuid, '032278cf-dda8-4a51-bcf6-31a1d4bd7f0c'::uuid, 363, 32, '2026-12-12 02:27:39+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '7c25e2b9-ad64-4363-ae73-02ef227c7624'::uuid, 'cbe433b4-6c9a-4466-89be-39a124539c3b'::uuid, 363, 33, '2026-12-13 04:04:25+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '5cdde94f-1568-4383-9769-3e92b0e7fa37'::uuid, '90f2ed8d-c061-40bf-b65f-62b901d7e065'::uuid, 363, 34, '2026-12-13 02:52:55+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '7f412e63-f87f-412e-a1a0-5c203fc660a4'::uuid, '9c88dffe-335e-4cc1-bbdb-8715788548d8'::uuid, 363, 35, '2026-12-12 03:56:39+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '70117728-d7c2-4ade-8ccd-ef2f9f236113'::uuid, 'a176eb9b-7ecb-4b03-ba0c-6d910e0e0916'::uuid, 363, 35, '2026-12-12 03:56:43+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, 'bd717f0b-9e1c-47e2-b2c1-91a751e223fd'::uuid, '09f4823e-4fc3-4bf6-b06a-fbc501ab49a1'::uuid, 363, 38, '2026-12-13 02:05:52+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '3af740ed-f765-4a8b-8e27-311fd4322876'::uuid, '5a79785c-b62d-436f-803c-821d885b5102'::uuid, 363, 38, '2026-12-13 02:06:00+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, 'ac97154f-6c68-43db-a5aa-cbd4c53a577b'::uuid, 'a4abab8e-8f04-4eca-badd-6ad00ce6ec25'::uuid, 363, 40, '2026-12-11 00:17:50+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, 'fd6adedb-8f84-498a-8391-0362a9a9ef7a'::uuid, 'aeb562ef-0255-4f13-b69e-aab7fd79bbe1'::uuid, 363, 40, '2026-12-11 00:17:50+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '940dbb7a-6971-4317-a21b-c4271680abae'::uuid, '29d9926c-f2a6-49f2-944d-85307efee54c'::uuid, 363, 41, '2026-12-11 04:01:26+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '4dd76c0e-c755-46fc-95b6-f545bb1de646'::uuid, '087218b4-24c6-4de4-a702-ac073d014704'::uuid, 363, 42, '2026-12-11 05:24:44+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '45e70db8-b8ba-42eb-b63a-ce20ab5c06f3'::uuid, '13f3b8a2-23d5-4ff2-98e5-bc3db3a1a73c'::uuid, 363, 42, '2026-12-11 05:24:44+00'::timestamptz, NULL::uuid),
      ('move', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, 'e4d7ec7c-5337-42f8-9aa5-dea8bd206bc3'::uuid, 'a00e0744-2d00-42c0-95ec-cdccb59f272c'::uuid, 363, 97, '2026-12-11 05:59:25+00'::timestamptz, NULL::uuid),
      ('move', '528e23a1-0493-4158-8fbd-518b29f4881b'::uuid, '940f78e7-6642-4bb4-abd6-31ed98f761e0'::uuid, 'bcb5c9bc-f473-4384-96a0-f95dbabc1941'::uuid, 385, 243, '2026-11-14 08:17:40+00'::timestamptz, NULL::uuid),
      ('move', '528e23a1-0493-4158-8fbd-518b29f4881b'::uuid, 'c6297676-217a-4243-9945-cc927f0b1542'::uuid, '7199c0da-474d-4f11-809b-26d280251aea'::uuid, 385, 414, '2026-11-14 08:04:58+00'::timestamptz, NULL::uuid),
      ('move', '6e342620-1c79-4e91-a6fe-73fe53f40c97'::uuid, '022217a3-c599-45ba-b3b2-82721cc6518b'::uuid, '10238104-2682-41b5-a8db-6fbbf0e51458'::uuid, 431, 355, '2026-11-29 06:42:56+00'::timestamptz, NULL::uuid),
      ('hide', '098c9838-6710-43c8-8650-6e2b285bdb16'::uuid, 'e2c8dae6-574b-4b06-9d83-7ff7b8fe08d5'::uuid, '2b933b0f-8d65-4755-a13c-a7e15851a4ca'::uuid, 28, 30, '2026-07-19 00:13:33+00'::timestamptz, '6da58655-6204-45c8-8af9-3a1619fb81ce'::uuid),
      ('hide', '3bc750e4-0da9-49d9-98b7-449345696cf7'::uuid, '680612f1-f7c9-467b-963e-c1673003e46e'::uuid, '07fae5fa-340a-4cf9-b379-3fb913c03d66'::uuid, 149, 150, '2022-05-08 03:58:12+00'::timestamptz, '7c30dc5c-f198-42cf-b41f-9eba40fc4563'::uuid),
      ('hide', '3bc750e4-0da9-49d9-98b7-449345696cf7'::uuid, '3c1b05ab-7b96-49c1-bf77-2c62c1783fa2'::uuid, '4d312f93-f031-457e-b6e0-679c206ccdc1'::uuid, 149, 151, '2022-05-08 03:56:24+00'::timestamptz, '52de0da9-9c48-4e32-99e1-c8e8777ca25e'::uuid),
      ('hide', '9d21d51d-55ef-4f55-8c56-fec6d4306bc4'::uuid, '461d8933-7f43-4f40-b853-006e1f90e91f'::uuid, 'ceb5c682-4717-4dbd-a7b2-5ee8ab3c70a7'::uuid, 164, 114, '2026-08-15 08:58:02+00'::timestamptz, 'f25bbb7b-ddfe-4ad8-a6a3-31aea803caea'::uuid),
      ('hide', 'd8af038d-529f-4c2b-99f4-2925ea613ea6'::uuid, 'a572476f-82ee-4a81-9e18-e2177426efd0'::uuid, 'df86e90d-5df4-4065-ae31-b054a2b8ec0f'::uuid, 205, 327, '2026-11-22 02:57:03+00'::timestamptz, '0bdd10aa-f1df-46ee-9189-79cfdd3b6b17'::uuid),
      ('hide', 'd8af038d-529f-4c2b-99f4-2925ea613ea6'::uuid, 'ccb1d84e-495d-49a3-8a01-5c133412dfe7'::uuid, 'eb87a762-6593-4022-9daf-b83434cb81ba'::uuid, 205, 328, '2026-11-22 03:16:16+00'::timestamptz, '9127f0d1-953f-4759-bdfe-4473b63ad580'::uuid),
      ('hide', 'd8af038d-529f-4c2b-99f4-2925ea613ea6'::uuid, '70fb40da-fd48-4045-9c88-b8635196ee20'::uuid, '5c774e56-dd9a-4906-9efb-0980307c3faf'::uuid, 205, 329, '2026-11-22 03:50:52+00'::timestamptz, '636b8427-294e-42f8-a725-cd0d67352289'::uuid),
      ('hide', '911b0bbf-506b-42ee-8ad8-68ff8c3d78d8'::uuid, 'e05ddf54-45e9-4c62-b0d0-ddea8283ea86'::uuid, 'ac4b09d2-42c4-427c-8296-762ae23d0b61'::uuid, 207, 206, '2026-10-09 07:51:17+00'::timestamptz, 'a4318ab1-ea4b-4af4-a48f-b9a22f978863'::uuid),
      ('hide', '5f3d9e1b-5e30-4831-b137-03cf5049cb26'::uuid, 'fc9c825c-b78e-4b62-a9f2-4d9ed225e9e6'::uuid, '4760daaf-2112-4e66-8bc3-08792bc184e4'::uuid, 210, 206, '2026-11-03 02:22:00+00'::timestamptz, '76826281-52bf-46a6-afe5-824d062614cc'::uuid),
      ('hide', '5f3d9e1b-5e30-4831-b137-03cf5049cb26'::uuid, 'e726b169-c197-4624-9a81-a2594cf5d3ed'::uuid, '08399007-e9eb-4867-9b6f-6bcb74980593'::uuid, 210, 208, '2026-11-03 03:09:34+00'::timestamptz, 'ccd042b5-ee79-45b0-85c3-ee5b1d40a9a1'::uuid),
      ('hide', 'b0bf27d5-ddf3-4202-9f40-724fafc6e7d8'::uuid, '53441f99-4d24-48b5-92d4-2fec03db5569'::uuid, 'e7214463-a4ba-44f3-a4e1-ad53cf1f6b3d'::uuid, 274, 271, '2026-11-25 04:45:53+00'::timestamptz, 'a06f24d7-9a24-4746-ae0f-dd3e68531937'::uuid),
      ('hide', '9c29cdc5-112b-4ec9-b758-fbc9b751c5b8'::uuid, '0bf56484-42ad-4467-bd46-1f35de8b1698'::uuid, '90923be0-7aa5-47d7-b489-0ea65bf5334a'::uuid, 301, 204, '2025-06-24 08:05:27+00'::timestamptz, '4cca993a-0023-41b3-bcd8-bed6866cdc10'::uuid),
      ('hide', '911b0bbf-506b-42ee-8ad8-68ff8c3d78d8'::uuid, '0d352d19-8255-4088-8804-e6004fe33b98'::uuid, '081fdbb4-fe80-4dfb-b657-00c0656e6f4d'::uuid, 338, 421, '2026-06-04 02:50:33+00'::timestamptz, '8f01fb93-d14c-4f41-a852-e6a014b480f9'::uuid),
      ('hide', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '8bedd002-9e0a-4037-bc96-55f8e8e98421'::uuid, '8b77fe7d-cb5f-45f6-8188-f8ba7af22b62'::uuid, 347, 349, '2025-12-20 03:31:24+00'::timestamptz, 'c19f9589-5edf-480a-9681-6bad309ffd95'::uuid),
      ('hide', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '7b2f97cc-7797-4096-810c-9748ad61be2f'::uuid, 'accbf507-ba11-4350-85ba-6eee33520ce7'::uuid, 347, 350, '2025-12-20 06:26:29+00'::timestamptz, 'f67f031d-b603-4c40-898b-6d4cabe6609c'::uuid),
      ('hide', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, 'bc615f35-d43e-4404-8e9f-a4abe3a74915'::uuid, 'd8cc4f17-b084-4261-aa9a-2aeec82993dc'::uuid, 347, 351, '2025-12-20 02:17:19+00'::timestamptz, '9563a3c4-cd42-4970-804f-342bf8dc8d1a'::uuid),
      ('hide', '815edb6a-5d8b-4c20-a8f4-6211b5f2adba'::uuid, '88f427ae-9e11-4c25-8646-2f2b3d956871'::uuid, '885c8343-3210-436d-9dff-0d778cb03f5c'::uuid, 349, 351, '2025-12-20 02:17:19+00'::timestamptz, '9563a3c4-cd42-4970-804f-342bf8dc8d1a'::uuid),
      ('hide', '911b0bbf-506b-42ee-8ad8-68ff8c3d78d8'::uuid, '866430ff-9fe2-4545-88b7-b8c88b1a1993'::uuid, 'eb90604e-3750-4c6e-ad4a-acff21a83562'::uuid, 414, 243, '2026-06-24 02:40:41+00'::timestamptz, '50d1cbaa-f184-4e81-a009-a4e7431a2fdd'::uuid)
    ) AS x(action, user_public_id, visit_id, photo_id, from_id, to_id, shot_at, dup_visit_id)
  LOOP
    SELECT auth_uid INTO v_uid FROM public.app_user WHERE id = t.user_public_id;
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'app_user not found: %', t.user_public_id;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.manhole WHERE id = t.to_id) THEN
      RAISE EXCEPTION 'manhole % が無い', t.to_id;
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
