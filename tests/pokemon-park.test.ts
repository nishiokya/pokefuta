import test from 'node:test';
import assert from 'node:assert/strict';
import { openedLabel, parsePokemonPark, pokemonParkLead } from '../src/lib/pokemon-park.ts';

// 図鑑（pokefuta-tracker export_app_snapshot.py の attach_pokemon_parks）が書く形
const snapshotManhole = {
  id: 91,
  pokemon_park: {
    id: 'LP01',
    name: 'ラッキー公園 in なみえまち',
    pokemon: 'ラッキー',
    prefecture: '福島県',
    city: '浪江町',
    place: '道の駅なみえ',
    open_date: '2021-12-12',
    official_url: 'https://www.pokemon.jp/info/event/detail/20258.html',
    viewing_hours: '',
    viewing_hours_note: '',
    viewing_hours_url: '',
    viewing_hours_verified_at: '',
    feature_url: 'https://data.pokefuta.com/features/pokemon-parks/',
  },
};

test('スナップショットの pokemon_park を読み、図鑑と同じ1文にする', () => {
  const park = parsePokemonPark(snapshotManhole);
  assert.ok(park);
  assert.equal(park.openedLabel, '2021年12月12日');
  assert.equal(park.viewingHours, '');
  assert.equal(
    pokemonParkLead(park),
    'このポケふたは「ラッキー公園 in なみえまち」（道の駅なみえ）にあります。ラッキーをはじめポケモンの遊具がある公園で、2021年12月12日に開園しました。',
  );
});

test('公園の外の蓋・形が違うときは null（札も欄も出さない）', () => {
  assert.equal(parsePokemonPark({ id: 1 }), null);
  assert.equal(parsePokemonPark(null), null);
  assert.equal(parsePokemonPark({ pokemon_park: { name: '' } }), null);
  assert.equal(parsePokemonPark({ pokemon_park: 'x' }), null);
});

test('https 以外のリンクは出さず、特集は図鑑のURLに限る', () => {
  const park = parsePokemonPark({
    pokemon_park: { name: 'サンド公園', official_url: 'javascript:alert(1)', viewing_hours_url: 'http://x', feature_url: 'https://evil.example/' },
  });
  assert.ok(park);
  assert.equal(park.officialUrl, '');
  assert.equal(park.viewingHoursUrl, '');
  assert.equal(park.featureUrl, 'https://data.pokefuta.com/features/pokemon-parks/');
});

test('場所が公園名に含まれるときは括弧を付けない・開園日が無いとき', () => {
  const park = parsePokemonPark({ pokemon_park: { name: 'ヤドン公園', place: 'ヤドン公園', pokemon: '' } });
  assert.ok(park);
  assert.equal(pokemonParkLead(park), 'このポケふたは「ヤドン公園」にあります。ポケモンの遊具がある公園です。');
  assert.equal(openedLabel('2023/04/14'), '');
});
