/**
 * ポケモン公園の中にあるポケふたの案内（「🛝 ポケモン公園の中」の札と欄）。
 *
 * 公園のデータは図鑑（pokefuta-tracker `dataset/pokemon_park.tsv`、手で更新）にあり、
 * `export_app_snapshot.py` が園内の蓋の行にだけ `pokemon_park` として載せる。
 * 写真館では公園の一覧を持たず、これを読むだけにする（図鑑の詳細ページと同じ内容が出る）。
 * 公園の外の蓋や、古いスナップショットでは `pokemon_park` が無い。そのときは何も出さない。
 */

export interface PokemonPark {
  id: string;
  name: string;
  /** 推しポケモン（「ラッキー」） */
  pokemon: string;
  prefecture: string;
  city: string;
  /** 公園がある場所（「道の駅なみえ」）。分からなければ空 */
  place: string;
  /** 「2021年12月12日」。分からなければ空 */
  openedLabel: string;
  /** ポケモン公式か自治体のお知らせ（https のみ）。無ければ空 */
  officialUrl: string;
  /** 開園時間。見学時間に制限がある公園だけ入っている */
  viewingHours: string;
  viewingHoursNote: string;
  viewingHoursUrl: string;
  viewingHoursVerifiedAt: string;
  /** 図鑑の特集「全国のポケモン公園とポケふた」 */
  featureUrl: string;
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const httpsUrl = (value: unknown): string => {
  const url = str(value);
  return url.startsWith('https://') ? url : '';
};

const DEFAULT_FEATURE_URL = 'https://data.pokefuta.com/features/pokemon-parks/';

/** 「2021-12-12」→「2021年12月12日」。形が違えば空 */
export function openedLabel(value: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(value));
  return m ? `${m[1]}年${Number(m[2])}月${Number(m[3])}日` : '';
}

/** スナップショットの蓋（またはその `pokemon_park`）から読む。名前の無いものは捨てる */
export function parsePokemonPark(manhole: unknown): PokemonPark | null {
  if (!manhole || typeof manhole !== 'object') return null;
  const raw = (manhole as Record<string, unknown>).pokemon_park;
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  const name = str(body.name);
  if (!name) return null;
  const feature = httpsUrl(body.feature_url);
  return {
    id: str(body.id),
    name,
    pokemon: str(body.pokemon),
    prefecture: str(body.prefecture),
    city: str(body.city),
    place: str(body.place),
    openedLabel: openedLabel(body.open_date),
    officialUrl: httpsUrl(body.official_url),
    viewingHours: str(body.viewing_hours),
    viewingHoursNote: str(body.viewing_hours_note),
    viewingHoursUrl: httpsUrl(body.viewing_hours_url),
    viewingHoursVerifiedAt: str(body.viewing_hours_verified_at),
    featureUrl: feature.startsWith('https://data.pokefuta.com/') ? feature : DEFAULT_FEATURE_URL,
  };
}

/** 欄の最初の1文（図鑑の詳細ページ `_park_section_html` と同じ言い方） */
export function pokemonParkLead(park: PokemonPark): string {
  const where = park.place && !park.name.includes(park.place) ? `「${park.name}」（${park.place}）` : `「${park.name}」`;
  const kind = park.pokemon ? `${park.pokemon}をはじめポケモンの遊具がある公園` : 'ポケモンの遊具がある公園';
  const opened = park.openedLabel ? `で、${park.openedLabel}に開園しました。` : 'です。';
  return `このポケふたは${where}にあります。${kind}${opened}`;
}
