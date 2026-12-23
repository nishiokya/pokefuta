import { tripManifestId } from '../src/lib/trip-manifest';
import { MAX_IMAGE_BYTES, readTripImage } from '../src/lib/trip-thumbnail';
import { journalPhotoSide, tripCardUrl, tripShareText, movePhoto, suggestedStyle } from '../src/lib/trip-style';
import test from 'node:test';
import assert from 'node:assert/strict';
import { tripDay } from '../src/lib/trip-day';
import { initialUploadIds, selection, summarizeTrip, type TripPhoto } from '../src/lib/trip-card';

function photo(n: number): TripPhoto {
  return {
    id: '00000000-0000-4000-8000-' + String(n).padStart(12, '0'),
    manhole_id: n, storage_key: 'key',
    visit: { is_public: true, user_id: 'owner', shot_at: '2026-12-01T15:00:00Z' },
    manhole: { prefecture: '鹿児島県', municipality: '指宿市', pokemons: [] },
  };
}
const rows = [photo(1), photo(2)];
const input = { ids: rows.map(p => p.id).reverse(), dates: false };

test('1〜9枚、重複や不正なIDを除外。公開に不要な入力を捨てる', () => {
  assert.deepEqual(selection({ ...input, lat: 1, user_id: 'other' }), input);
  for (const ids of [[], [null], ['bad'], [photo(1).id, photo(1).id], Array.from({length:10}, (_,i)=>photo(i).id)]) {
    assert.equal(selection({ ids, dates: false }), null);
  }
  assert.equal(selection({ ...input, dates: 'false' }), null);
});

test('非公開化、削除、所有者違い、所属情報なしは旅全体を閉じる', () => {
  assert.equal(summarizeTrip(input, rows, 'other'), null);
  assert.equal(summarizeTrip(input, rows.slice(1)), null);
  const other = photo(1);
  other.visit!.is_public = false;
  assert.equal(summarizeTrip(input, [other, rows[1]]), null);
  other.visit!.is_public = true;
  other.visit!.user_id = 'other';
  assert.equal(summarizeTrip(input, [other, rows[1]]), null);
  assert.equal(summarizeTrip(input, [{ ...rows[0], manhole: null }, rows[1]]), null);
});

test('選択順を保ち、日付を既定で隠し、図鑑ルートを案内する', () => {
  const trip = summarizeTrip(input, rows, 'owner')!;
  assert.deepEqual(trip.photos.map(p => p.id), input.ids);
  assert.equal(trip.title, '鹿児島県のポケふた旅');
  assert.equal(trip.stats, '2枚のポケふた ・ 1市町村');
  assert.equal(trip.routes[0].slug, 'ibusuki');
  assert.equal(trip.date, '');
});

test('撮影期間はJST。同じふたへの再訪は1枚に数える', () => {
  const second = photo(2);
  second.manhole_id = 1;
  second.visit!.shot_at = '2026-12-01T14:59:59Z';
  const trip = summarizeTrip({ ...input, dates: true }, [photo(1), second])!;
  assert.equal(trip.date, '2026-12-01 〜 2026-12-02');
  assert.equal(trip.stats, '1枚のポケふた ・ 1市町村');
  assert.equal(tripDay('bad'), '');
});


test('ぬいぐるみ写真を優先し、4か所以上でコレクションを提案する', () => {
  const photos = [1, 2, 3, 3].map(lid => ({ lid }));
  assert.equal(suggestedStyle(photos), 'journal');
  assert.equal(suggestedStyle([...photos, { lid: 4 }]), 'archive');
  assert.equal(suggestedStyle([...photos, { lid: 4, plush: true }]), 'diary');
});

test('表紙と順序の変更は元の写真を保持する', () => {
  const ids = ['a','b','c'];
  assert.deepEqual(movePhoto(ids, 2, 0), ['c','a','b']);
  assert.deepEqual(movePhoto(ids, 1, 2), ['a','c','b']);
  assert.deepEqual(movePhoto(ids, 0, -1), ids);
  assert.deepEqual(ids, ['a','b','c']);
});

test('タイトル・テンプレート・向きを限定し、旧形式も表示する', () => {
  const custom = selection({ ...input, title: '  指宿へ  ', template: 'diary', format: 'portrait' })!;
  const result = summarizeTrip(custom, rows)!;
  assert.equal(result.title, '指宿へ');
  assert.equal(result.template, 'diary');
  assert.equal(result.format, 'portrait');
  assert.equal(result.heading, 'Ibusuki');
  assert.equal(summarizeTrip(input, rows)?.template, 'archive');
  for (const extra of [{ title: '旅'.repeat(25) }, { title: {} }, { title: '旅\n行' },
    { title: 'a\u202e' }, { format: 'square' }, { template: 'constructor' }, { template: null }]) {
    assert.equal(selection({ ...input, ...extra }), null);
  }
});

test('同じ所有者・写真順・表示設定なら同じリンクを再利用する', () => {
  const id = tripManifestId('owner', input);
  assert.equal(tripManifestId('owner', { ...input, template: 'archive', format: 'wide', title: '' }), id);
  assert.notEqual(tripManifestId('other', input), id);
  for (const change of [{ ids: [...input.ids].reverse() }, { dates: true }, { title: '旅' },
    { template: 'diary' }, { format: 'portrait' }] as const) {
    assert.notEqual(tripManifestId('owner', { ...input, ...change }), id);
  }
});

test('画像の取得失敗とContent-Lengthの上限超過を検出する', async () => {
  assert.equal((await readTripImage(new Response('ok'))).toString(), 'ok');
  await assert.rejects(readTripImage(new Response(null, { status: 404 })));
  await assert.rejects(readTripImage(new Response('x', {
    headers: { 'content-length': String(MAX_IMAGE_BYTES + 1) },
  })));
});

test('長さ不明の画像も上限を超えたらストリームを中断する', async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(MAX_IMAGE_BYTES));
      controller.enqueue(new Uint8Array(1));
    },
    cancel() { cancelled = true; },
  });
  await assert.rejects(readTripImage(new Response(body)), /大きすぎます/);
  assert.equal(cancelled, true);
});

test('10枚以上の初期選択は新しい撮影日と異なるふたを優先し、残りは新しい順に補う', () => {
  const choices = Array.from({ length: 12 }, (_, i) => ({
    id: String(i), day: '2026-12-' + (10 + i), lid: Math.min(i, 3),
  }));
  assert.deepEqual(initialUploadIds(choices), ['11', '2', '1', '0', '10', '9', '8', '7', '6']);
  assert.deepEqual(initialUploadIds(choices.map((c, lid) => ({ ...c, lid }))),
    ['11', '10', '9', '8', '7', '6', '5', '4', '3']);
  assert.deepEqual(initialUploadIds(choices.slice(0, 9)), choices.slice(0, 9).map(c => c.id));
});

test('横長はOGPと同じURLを使い、縦長だけクエリで指定する', () => {
  assert.equal(tripCardUrl('/trips/a', 'wide'), tripCardUrl('/trips/a'));
  assert.equal(tripCardUrl('/trips/a'), '/trips/a/card');
  assert.equal(tripCardUrl('/trips/a', 'portrait'), '/trips/a/card?format=portrait');
});

test('共有文に市町村と重複のないふたの数を使う', () => {
  const trip = summarizeTrip(input, rows)!;
  assert.equal(tripShareText(trip), '指宿市でポケふたを2枚見つけました！');
});

test('同じふたの別カットは1枚。撮影日やIDを共有文に足さない', () => {
  const same = rows.map(p => ({ ...p, manhole_id: 1, manhole: { ...p.manhole!, pokemons: ['イーブイ'] } }));
  const trip = summarizeTrip({ ...input, dates: true }, same)!;
  assert.equal(tripShareText(trip), '指宿市でイーブイのポケふたを発見！');
  assert.equal(trip.highlights, 'イーブイ');
  assert.equal(tripShareText(summarizeTrip({ ...input, title: 'やっと会えた！' }, same)!), 'やっと会えた！');
});

test('街の並びは写真の選択順。訪問順や移動経路を推測しない', () => {
  const two = [rows[0], { ...rows[1], manhole: { ...rows[1].manhole!, municipality: '鹿児島市' } }];
  const trip = summarizeTrip(input, two)!;
  assert.equal(trip.highlights, '鹿児島市・指宿市');
  assert.equal(tripShareText(trip), '鹿児島市・指宿市でポケふたを2枚見つけました！');
});

test('別の都道府県の同名市を共有文と見出しで区別し、同じ市の別カットはまとめる', () => {
  const photos = ['東京都', '広島県', '東京都'].map((prefecture, i) => ({
    ...photo(i + 1), manhole: { prefecture, municipality: '府中市', pokemons: [] },
  }));
  const trip = summarizeTrip({ ids: photos.map(p => p.id), dates: false }, photos)!;
  assert.equal(trip.stats, '3枚のポケふた ・ 2市町村 ・ 2都道府県');
  assert.equal(trip.highlights, '東京都府中市・広島県府中市');
  assert.equal(trip.caption, '東京都府中市・広島県府中市でポケふたを3枚見つけました！');
});

test('市町村が一部不明なら市町村の列挙と件数を省き、都道府県とふたの数で紹介する', () => {
  for (const municipality of [null, '', '  ']) {
    const mixed = [rows[0], { ...rows[1], manhole: { ...rows[1].manhole!, prefecture: '宮崎県', municipality } }];
    const trip = summarizeTrip(input, mixed)!;
    assert.equal(trip.caption, '今回のポケふた旅！ 2枚のポケふた ・ 2都道府県');
    assert.equal(trip.highlights, '');
    assert.equal(trip.location, '宮崎県・鹿児島県');
    assert.equal(summarizeTrip({ ...input, title: '九州旅行' }, mixed)!.caption, '九州旅行');
  }
});

test('旅行雑誌の写真は表紙・小窓ごとに実際の描画寸法で処理する', () => {
  assert.equal(journalPhotoSide(true, 1, 0), 984);
  assert.deepEqual([0, 1, 2].map(i => journalPhotoSide(true, 3, i)), [686, 280, 280]);
  assert.deepEqual([0, 1, 2].map(i => journalPhotoSide(false, 3, i)), [630, 224, 224]);
});
