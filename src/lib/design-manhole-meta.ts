/**
 * デザインマンホール詳細ページの title / description。
 *
 * 投稿の題名は「ガンダムマンホール」のように作品名だけのことが多く、同じ題名のページが
 * 何十枚も並ぶと検索ではどれも同じページに見える。図鑑のスナップショット
 * （design_manholes.ndjson）にある都道府県・市区町村と、短い説明文（設置場所の名前が
 * 入っていることが多い）を括弧で添えて、1枚ずつ見分けられる title にする。
 * スナップショットに載る前（投稿の翌日まで）は場所が無いので、これまでの形のまま。
 */

export interface DesignManholeMetaInput {
  title: string | null;
  description: string | null;
  submitter_name: string | null;
}

export interface DesignManholePlace {
  prefecture?: string;
  city?: string;
  address?: string;
}

/** 括弧に添える設置場所の名前として使う説明文の上限（これより長い説明文は感想や道順のことが多い） */
const LANDMARK_MAX_LENGTH = 20;
const DESCRIPTION_EXCERPT_MAX_LENGTH = 80;

export const displayDesignManholeTitle = (title: string | null) => title?.trim() || 'デザインマンホール';

/** 説明文が「天塩川河川公園」のような短い場所の名前なら返す。文になっているものは使わない */
export function landmarkFromDescription(description: string | null, title: string): string | null {
  const text = description?.trim();
  if (!text || text.length > LANDMARK_MAX_LENGTH) return null;
  if (/[\n。、！？!?]/.test(text)) return null;
  if (text === title) return null;
  return text;
}

/** 住所から県と市区町村を外した町名（「北海道天塩町新開通四丁目」→「新開通四丁目」）。外せなければ空 */
export function townFromAddress(address: string | undefined, prefecture: string, city: string): string {
  let rest = (address ?? '').replace(/[\s　]+/g, '');
  if (!rest) return '';
  if (prefecture && rest.startsWith(prefecture)) rest = rest.slice(prefecture.length);
  const cityCompact = city.replace(/[\s　]+/g, '');
  if (cityCompact && rest.startsWith(cityCompact)) return rest.slice(cityCompact.length);
  const cityHead = city.split(/[\s　]+/)[0];
  if (cityHead && rest.startsWith(cityHead)) return rest.slice(cityHead.length);
  return '';
}

function excerpt(text: string): string {
  return text.length > DESCRIPTION_EXCERPT_MAX_LENGTH ? `${text.slice(0, DESCRIPTION_EXCERPT_MAX_LENGTH)}…` : text;
}

export function buildDesignManholeMeta(
  designManhole: DesignManholeMetaInput,
  place: DesignManholePlace | null,
  siteName: string
): { title: string; description: string } {
  const name = displayDesignManholeTitle(designManhole.title);
  const userDescription = designManhole.description?.trim() || '';
  const fallbackDescription =
    userDescription ||
    `${designManhole.submitter_name ? `${designManhole.submitter_name}さんが見つけた` : 'みんなで集める'}ご当地デザインマンホール。ポケふた以外のオンリーワンなマンホールのコレクション。`;

  // 図鑑の市区町村は「名古屋市　北区」のように空白を挟むことがある。表示では詰め、照合は市の部分で行う
  const city = (place?.city ?? '').replace(/[\s　]+/g, '');
  const cityHead = (place?.city ?? '').split(/[\s　]+/)[0];
  const prefecture = place?.prefecture ?? '';
  const area = `${prefecture}${city}`;
  const landmark = landmarkFromDescription(designManhole.description, name);
  // 題名に市区町村（無ければ県）が入っているなら、括弧で繰り返さない
  const areaInName = Boolean(area) && name.includes(cityHead || prefecture);
  // 設置場所の名前が無いときは、住所の町名（県・市区町村より後ろ）で1枚ずつ見分けられるようにする
  const town = landmark ? '' : townFromAddress(place?.address, prefecture, place?.city ?? '');
  const parts = [areaInName ? town : `${area}${town}`, landmark ?? ''].filter(Boolean);

  const title = parts.length
    ? `${name}（${parts.join('・')}） | みんなのデザインマンホール | ${siteName}`
    : `${name} | みんなのデザインマンホール | ${siteName}`;
  if (!area) return { title, description: fallbackDescription };

  const where = landmark ? `${area}の${landmark}` : area;
  const sentences = [`${where}にある「${name}」の写真。`];
  if (userDescription && !landmark) sentences.push(excerpt(userDescription));
  if (place?.address) sentences.push(`住所：${place.address}`);
  sentences.push('みんなで集めるご当地デザインマンホールのコレクションです。');
  return { title, description: sentences.join(' ') };
}
