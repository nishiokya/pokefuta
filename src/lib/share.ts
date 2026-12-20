const DEFAULT_HASHTAGS = ['ポケふた', 'ポケモンマンホール'];
// サイト名のタグ。ポケふた以外の文脈（デザインマンホール等）でも、X のシェアには必ず付ける
const SITE_HASHTAG = 'ポケふた写真館';

function normalizeHashtag(tag: string): string {
  return tag.replace(/^#+/, '').trim();
}

export { socialCampaignUrl } from './analytics/social-referral';

export function buildXShareUrl(
  text: string,
  pageUrl: string,
  hashtags: string[] = [],
  options: { includeDefaultHashtags?: boolean } = {}
): string {
  // デザインマンホール等ポケふた以外の文脈では includeDefaultHashtags: false で
  // 「ポケふた」タグの強制付与を外せる。サイト名のタグ（SITE_HASHTAG）は外さない
  const includeDefaults = options.includeDefaultHashtags ?? true;
  const mergedHashtags = Array.from(
    new Set(
      [...hashtags, ...(includeDefaults ? DEFAULT_HASHTAGS : []), SITE_HASHTAG]
        .map(normalizeHashtag)
        .filter(Boolean)
    )
  );

  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(pageUrl)}&hashtags=${encodeURIComponent(mergedHashtags.join(','))}`;
}

export function designManholeShareText(title: string | null): string {
  return title
    ? `「${title}」のデザインマンホールを見つけました！`
    : `素敵なデザインマンホールを見つけました！`;
}

export function buildLineShareUrl(pageUrl: string): string {
  return `https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(pageUrl)}`;
}

export function manholeShareText(municipality: string, pokemons: string[] = []): string {
  const pokemonStr = pokemons.slice(0, 3).join('・');
  return pokemonStr
    ? `${pokemonStr}のポケふたを${municipality}で見つけました！`
    : `${municipality}のポケふたを見つけました！`;
}

export function photoShareText(municipality: string, hashtags: string[] = [], pokemons: string[] = []): string {
  const pokemonStr = pokemons.slice(0, 3).join('・');
  const titleTags = hashtags.slice(0, 2).join(' ');
  const base = pokemonStr
    ? `${pokemonStr}のポケふたを${municipality}で記録しました！`
    : `${municipality}のポケふたを記録しました！`;
  return [base, titleTags].filter(Boolean).join('\n');
}

export function visitsShareText(stampCount: number): string {
  return `ポケふた旅を続けています！\n${stampCount}枚のポケふたを巡りました`;
}

export function userVisitsShareText(
  displayName: string,
  stampCount: number,
  prefectureCount: number
): string {
  return `${displayName}のポケふたスタンプ帳\n${stampCount}枚のスタンプ・${prefectureCount}都道府県を巡りました！`;
}

export function prefectureProgressShareText(
  completedPrefectureCount: number,
  totalPrefectureCount: number
): string {
  return `${completedPrefectureCount}/${totalPrefectureCount}都道府県のポケふたを制覇しました！`;
}

/** 県バッジ単位の共有文。制覇済みは枚数を添えて実績として言い切る */
export function prefectureBadgeShareText(
  prefectureName: string,
  visited: number,
  total: number,
  complete: boolean,
  /** 制覇したあとに増えて、まだ行っていない枚数（増えた枚数ではない） */
  newSinceComplete = 0
): string {
  if (complete && newSinceComplete > 0) {
    return `${prefectureName}のポケふた${total}枚を制覇済み。新しく増えたポケふたも、あと${newSinceComplete}枚まわりに行きます！`;
  }
  return complete
    ? `${prefectureName}のポケふた${total}枚、全部まわりました！`
    : `${prefectureName}のポケふた、あと${Math.max(total - visited, 0)}枚でコンプリートです！`;
}

/** 図鑑は分母(総種類数)を出すと数字が小さく見えるので、集めた種類数だけを言う */
export function pokedexShareText(collectedCount: number): string {
  return `ポケふた巡りで${collectedCount}種類のポケモンに会いました！`;
}

export function prefectureCardShareText(
  prefectureName: string,
  visited: number,
  total: number,
  complete: boolean
): string {
  return complete
    ? `${prefectureName}のポケふたを全て制覇しました！`
    : `${prefectureName}のポケふたを${visited}/${total}枚制覇中です！`;
}

/** 既存の非公開訪問への追加もあるので、フォームの希望値では判定しない。 */
export function publicUploadPhotoId(result: { visit_is_public?: unknown; image?: { id?: unknown } | null }): string | undefined {
  const id = result.image?.id;
  return result.visit_is_public === true && typeof id === 'string' && id.trim() ? id : undefined;
}
