import assert from 'node:assert/strict';
import test from 'node:test';
import { recapYearRange, summarizeRecapVisits } from '../src/lib/year-recap';

test('annual visits count each lid, prefecture and Pokémon once', () => {
  const one = { manhole_id: 1, manhole_prefecture: '宮城県', manhole_pokemons: ['ラプラス', 'ローカルActs'] };
  assert.deepEqual(summarizeRecapVisits([
    one,
    one,
    { manhole_id: 2, manhole_prefecture: '宮城県', manhole_pokemons: ['ラプラス', 'ピカチュウ'] },
    { manhole_id: 3, manhole_prefecture: '北海道', manhole_pokemons: null },
    { manhole_id: null, manhole_prefecture: '東京都', manhole_pokemons: ['ニャース'] },
  ]), {
    manholeCount: 3,
    prefectures: ['宮城県', '北海道'],
    pokemonCount: 2,
  });
});

test('annual range uses Japanese calendar boundaries', () => {
  assert.deepEqual(recapYearRange(2026), {
    start: '2025-12-31T15:00:00.000Z',
    end: '2026-12-31T15:00:00.000Z',
  });
});
