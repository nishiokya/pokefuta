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
