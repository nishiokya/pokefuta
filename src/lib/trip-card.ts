import areas from './trip-areas.json';

export const MAX_TRIP_PHOTOS = 9;
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export type TripSelection = { ids: string[]; dates: boolean };

export function selection(input: unknown): TripSelection | null {
  if (!input || typeof input !== 'object') return null;
  const { ids, dates } = input as Partial<TripSelection>;
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_TRIP_PHOTOS ||
      new Set(ids).size !== ids.length || !ids.every(id => typeof id === 'string' && uuid.test(id)) ||
      typeof dates !== 'boolean') return null;
  return { ids, dates };
}

export type TripPhoto = {
  id: string;
  storage_key: string;
  manhole_id: number;
  manhole: { prefecture: string; municipality: string | null; pokemons: string[] | null } | null;
  visit: { user_id: string; is_public: boolean; shot_at: string } | null;
};

export function tripDay(time: string) {
  const ms = Date.parse(time);
  return Number.isFinite(ms) ? new Date(ms + 9 * 3600000).toISOString().slice(0, 10) : '';
}

// 公開時も閲覧時も全件を照合。欠けた写真を別の写真で補わない。
export function summarizeTrip(input: TripSelection, rows: TripPhoto[], owner?: string) {
  const photos = input.ids.map(id => rows.find(row => row.id === id));
  const user = owner ?? photos[0]?.visit?.user_id;
  if (!user || !photos.every((p): p is TripPhoto => !!p?.manhole && p.visit?.is_public === true &&
      p.visit.user_id === user)) return null;
  const lids = new Set(photos.map(p => p.manhole_id));
  const places = photos.map(p => p.manhole!);
  const prefectures = [...new Set(places.map(p => p.prefecture).filter(Boolean))];
  const cities = new Set(places.filter(p => p.municipality).map(p => p.prefecture + p.municipality));
  const days = input.dates ? [...new Set(photos.map(p => tripDay(p.visit!.shot_at)).filter(Boolean))].sort() : [];
  const date = days.length > 1 ? days[0] + ' 〜 ' + days[days.length - 1] : days[0] || '';
  const title = prefectures.length === 1 ? prefectures[0] + 'のポケふた旅' : '今回のポケふた旅';
  const stats = [lids.size + '枚のポケふた', cities.size && cities.size + '市町村', prefectures.length > 1 && prefectures.length + '都道府県'].filter(Boolean).join(' ・ ');
  // 図鑑 dataset/trip_areas.json の掲載エリア。該当しなければ全国のルート一覧へ。
  const routes = areas.filter(area => area.ids.some(id => lids.has(id)));
  return { photos, title, stats, date, routes };
}
