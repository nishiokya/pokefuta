import assert from 'node:assert/strict';
import test from 'node:test';
import { selectRecapPhotos, recapYearRange, summarizeRecapVisits } from '../src/lib/year-recap';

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

test('recap uses different lids across the year, including a repeated final trip', () => {
  const rows = [1, 2, 3, 4, ...Array(14).fill(1)].map((manhole_id, i) => ({ manhole_id, latest_photo_id: String(i) }));
  assert.deepEqual(selectRecapPhotos(rows), ['0', '2', '3']);
  assert.deepEqual(selectRecapPhotos(rows.slice(0, 2)), ['0', '1']);
  assert.deepEqual(selectRecapPhotos(rows.slice(4)), ['4']);
  assert.deepEqual(selectRecapPhotos([{ manhole_id: null, latest_photo_id: 'a' }, { manhole_id: 2, latest_photo_id: null }]), []);
});
