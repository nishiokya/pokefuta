import { filterPokemons } from './manhole-label';
import { resolvePrefectureParam } from './prefectureSlug';

export const RECAP_YEAR = 2026;

export type RecapVisit = {
  manhole_id: number | null;
  manhole_prefecture: string | null;
  manhole_pokemons: string[] | null;
};

export function summarizeRecapVisits(visits: RecapVisit[]) {
  const manholes = new Set<number>();
  const prefectures = new Set<string>();
  const pokemons = new Set<string>();

  for (const visit of visits) {
    if (visit.manhole_id === null) continue;
    manholes.add(visit.manhole_id);
    const prefecture = visit.manhole_prefecture && resolvePrefectureParam(visit.manhole_prefecture);
    if (prefecture) prefectures.add(prefecture);
    for (const pokemon of filterPokemons(visit.manhole_pokemons)) {
      pokemons.add(pokemon);
    }
  }

  return {
    manholeCount: manholes.size,
    prefectures: Array.from(prefectures),
    pokemonCount: pokemons.size,
  };
}

export function recapYearRange(year: number) {
  return {
    start: new Date(`${year}-01-01T00:00:00+09:00`).toISOString(),
    end: new Date(`${year + 1}-01-01T00:00:00+09:00`).toISOString(),
  };
}

// 撮影順の先頭・中間・末尾から異なる蓋を選ぶ。最後が最初と同じ蓋なら一つ前へ戻る。
export function selectRecapPhotos(rows: { manhole_id: number | null; latest_photo_id: string | null }[]) {
  const photos = rows.filter(row => row.manhole_id !== null && row.latest_photo_id);
  if (!photos.length) return [];
  const first = photos[0];
  const last = [...photos].reverse().find(row => row.manhole_id !== first.manhole_id);
  if (!last) return [first.latest_photo_id!];
  const others = photos.filter(row => row.manhole_id !== first.manhole_id && row.manhole_id !== last.manhole_id);
  const middle = others[Math.floor(others.length / 2)];
  return [first, ...(middle ? [middle] : []), last].map(row => row.latest_photo_id!);
}
