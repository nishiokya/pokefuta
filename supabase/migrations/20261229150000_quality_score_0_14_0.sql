-- ---------------------------------------------------------------------------
-- 有効な採点の版を quality_score/0.14.0 に上げる（ai_tags のシーンとぬいぐるみの判定モデルを学習し直したものに替える）
--
-- k11 の manhole-score のシーン（ai_tags.scene）とぬいぐるみ等の属性を、10/24 以降に貼った正解
-- （約 6,200 枚。風景の基準「景色が主役で蓋は添え物」に合わせて貼り直した分を含む）で学習し直した。
-- ai_tags.model は 'scene_attrs/3' になる。
--   正解での成績（今のモデル → 新）: シーンの正解率 0.693 → 0.807、ぬいぐるみの F1 0.714 → 0.853、
--   中心の F1 0.695 → 0.837、風景の適合 0.931
--   本番の全写真（12/29 のバックアップ、15,767 枚）: ぬいぐるみ 851 → 808 枚（付く 59・外れる 102）、
--   風景 付く 104・外れる 58。中心と周辺の入れ替わりは約 3,300 枚（タグとしては出さない）
--   人物・雪・紅葉・足元・夜は変わらない。代表写真は lid_fits → rep_score で選び、シーンを使わないので変わらない
--   人間の判定で切り替えると決めた（比較回 2026-12-29-v7。数字と判定は k11 の manhole-score data/model_compare/ に残す）
-- スコア・ai_tags の形は 0.13.0 と同じなので、apply_photo_scores は変えない。
--
-- 版を上げると全写真が未採点扱いになり、次のジョブで scene / plush / plush_score / plush_box ほかが入れ替わる。
-- 版を上げる前の k11 のジョブ（0.13.0）は版不一致で止まるので、適用後に k11 側を 0.14.0 に切り替える。
-- アプリの変更は無い。
-- 検査: npm run verify:photo-scorer
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION scoring.active_version()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT 'quality_score/0.14.0'::text
$$;

ALTER FUNCTION scoring.active_version() OWNER TO postgres;
REVOKE ALL ON FUNCTION scoring.active_version() FROM PUBLIC, anon, authenticated, service_role;
