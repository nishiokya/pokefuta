import Link from 'next/link';
import { AI_TAG_HELP, photoAiTags } from '@/lib/photo-ai-tags';

/**
 * 自動で付いたタグ（ぬいぐるみ・夜・風景・人物・雪・紅葉・足元）を小さなチップで出す。
 * 投稿者の申告（LandscapePhotoBadge）と見分けられるよう色を変える。「AI」の印は付けず、
 * 自動判定であることは各画面の注釈（AI_TAG_HELP）で伝える。
 */
export default function AiPhotoTags({
  photo,
  compact = false,
  linkFeatures = false,
  overlay = false,
}: {
  photo: { ai_tags?: unknown; is_landscape?: boolean | null };
  /** 小さなタイル用（訪問一覧の見本など）。文字と余白を詰め、人物・足元は表示しない */
  compact?: boolean;
  /**
   * ぬいぐるみのチップを図鑑の特集ページへのリンクにする。
   * カード全体がリンクやボタンの場所では使わない（リンクの入れ子になる）
   */
  linkFeatures?: boolean;
  /** 写真の上に重ねる用。文字を詰めて影を付ける（人物・足元も出す） */
  overlay?: boolean;
}) {
  const tags = photoAiTags(photo, { compact });
  if (tags.length === 0) return null;
  return (
    <span className={`flex flex-wrap ${overlay ? 'gap-0.5' : 'gap-1'}`} title={AI_TAG_HELP}>
      {tags.map((tag) => {
        const chip = (
          <span
            className={`inline-flex items-center gap-1 rounded-full bg-indigo-50 font-bold text-indigo-900 ring-1 ring-indigo-200 ${
              overlay
                ? 'px-1.5 py-0 text-[10px] leading-4 shadow-sm'
                : compact ? 'px-1.5 py-0 text-[9px]' : 'px-2 py-0.5 text-xs'
            }`}
            aria-label={tag.ai ? `${tag.label}（AIによる自動判定）` : `${tag.label}（撮影時刻と場所から自動判定）`}
          >
            {tag.label}
          </span>
        );
        if (linkFeatures && tag.key === 'plush') {
          return (
            <Link prefetch={false} key={tag.key} href="https://data.pokefuta.com/gallery/plush/" aria-label="ぬいぐるみと一緒の写真をもっと見る" className="hover:opacity-80">
              {chip}
            </Link>
          );
        }
        return <span key={tag.key}>{chip}</span>;
      })}
    </span>
  );
}
