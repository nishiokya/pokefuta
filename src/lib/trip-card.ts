import { tripDay } from './trip-day';
import { isTripStyle, TITLE_LIMIT, type TripFormat, type TripStyle } from './trip-style';
import areas from './trip-areas.json';

export const MAX_TRIP_PHOTOS = 9;

// 上限を超える場合、新しい撮影日から各ふたの代表を選び、余った枠は新しい写真で埋める。
export function initialUploadIds(choices: { id: string; day?: string; lid?: number }[]) {
  if (choices.length <= MAX_TRIP_PHOTOS) return choices.map(c => c.id);
  const newest = [...choices].sort((a, b) => (b.day ?? '').localeCompare(a.day ?? ''));
  const seen = new Set<number>();
  const first: string[] = [];
  const rest: string[] = [];
  for (const { id, lid } of newest) {
    if (lid !== undefined && seen.has(lid)) rest.push(id);
    else {
      first.push(id);
      if (lid !== undefined) seen.add(lid);
    }
  }
  return [...first, ...rest].slice(0, MAX_TRIP_PHOTOS);
}

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export type TripSelection = { ids: string[]; dates: boolean; template?: TripStyle; title?: string; format?: TripFormat };

export function selection(input: unknown): TripSelection | null {
  if (!input || typeof input !== 'object') return null;
  const { ids, dates, template, title, format } = input as Partial<TripSelection>;
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_TRIP_PHOTOS ||
      new Set(ids).size !== ids.length || !ids.every(id => typeof id === 'string' && uuid.test(id)) ||
      typeof dates !== 'boolean') return null;
  if (template !== undefined && !isTripStyle(template)) return null;
  if (format !== undefined && format !== 'wide' && format !== 'portrait') return null;
  if (title !== undefined && (typeof title !== 'string' || Array.from(title).length > TITLE_LIMIT ||
      /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(title))) return null;
  const result: TripSelection = { ids, dates };
  if (title?.trim()) result.title = title.trim();
  if (template) result.template = template;
  if (format) result.format = format;
  return result;
}

export type TripPhoto = {
  id: string;
  storage_key: string;
  manhole_id: number;
  manhole: { prefecture: string; municipality: string | null; pokemons: string[] | null } | null;
  visit: { user_id: string; is_public: boolean; shot_at: string } | null;
};

// 公開時も閲覧時も全件を照合。欠けた写真を別の写真で補わない。
export function summarizeTrip(input: TripSelection, rows: TripPhoto[], owner?: string) {
  const photos = input.ids.map(id => rows.find(row => row.id === id));
  const user = owner ?? photos[0]?.visit?.user_id;
  if (!user || !photos.every((p): p is TripPhoto => !!p?.manhole && p.visit?.is_public === true &&
      p.visit.user_id === user)) return null;
  const lids = new Set(photos.map(p => p.manhole_id));
  const places = photos.map(p => p.manhole!);
  const prefectures = [...new Set(places.map(p => p.prefecture).filter(Boolean))];
  // 全件の市町村が判明しているときだけ、訪問先や市町村数を明記する。
  const cities = new Map<string, string>();
  for (const place of places) {
    const town = place.municipality?.trim();
    if (!town) {
      cities.clear();
      break;
    }
    cities.set(place.prefecture + town, town);
  }
  const shortNames = [...cities.values()];
  const towns = [...cities].map(([full, short]) =>
    shortNames.indexOf(short) === shortNames.lastIndexOf(short) ? short : full);
  const names = [...new Set(places.flatMap(p => p.pokemons ?? []).filter(Boolean))];
  const days = input.dates ? [...new Set(photos.map(p => tripDay(p.visit!.shot_at)).filter(Boolean))].sort() : [];
  const date = days.length > 1 ? days[0] + ' 〜 ' + days[days.length - 1] : days[0] || '';
  const defaultTitle = prefectures.length === 1 ? prefectures[0] + 'のポケふた旅' : '今回のポケふた旅';
  const stats = [lids.size + '枚のポケふた', cities.size && cities.size + '市町村', prefectures.length > 1 && prefectures.length + '都道府県'].filter(Boolean).join(' ・ ');
  // 図鑑 dataset/trip_areas.json の掲載エリア。該当しなければ全国のルート一覧へ。
  const routes = areas.filter(area => area.ids.some(id => lids.has(id)));
  const location = cities.size === 1 && prefectures.length === 1 ? [...cities.keys()][0] : prefectures.slice(0, 2).join('・');
  const area = routes.find(r => [...lids].every(id => r.ids.includes(id)));
  const heading = area ? area.slug.split('-').map(s => s[0].toUpperCase() + s.slice(1)).join(' ') : 'My Trip';
  const highlights = towns.length > 1 ? towns.slice(0, 3).join('・') : names.slice(0, 3).join('・');
  const caption = input.title || (towns.length === 1 && names.length && lids.size === 1
    ? towns[0] + 'で' + names.slice(0, 3).join('・') + 'のポケふたを発見！'
    : towns.length >= 1 && towns.length <= 3
      ? towns.join('・') + 'でポケふたを' + lids.size + '枚見つけました！'
      : defaultTitle + '！ ' + stats);
  return { photos, caption, highlights, title: input.title || defaultTitle, stats, date, routes, location, heading,
    count: lids.size, template: input.template ?? 'archive', format: input.format ?? 'wide' };
}
