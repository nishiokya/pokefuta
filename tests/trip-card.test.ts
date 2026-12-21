import { feedKey, feedPage } from '../src/lib/trip-feed';
import { tripManifestId } from '../src/lib/trip-manifest';
import { MAX_IMAGE_BYTES, readTripImage } from '../src/lib/trip-thumbnail';
import { tripCardUrl, tripShareText, movePhoto, suggestedStyle } from '../src/lib/trip-style';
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

test('共有文にはカードの自動タイトルと集計を使う', () => {
  const trip = summarizeTrip(input, rows)!;
  assert.equal(tripShareText(trip), '鹿児島県のポケふた旅！ ' + trip.stats);
});

test('みんなの旅は投稿の新しい順。同時刻もページをまたいで重複せず、新着でずれない', () => {
  const time = Date.parse('2026-12-21T10:00:00Z');
  const items = Array.from({ length: 10 }, (_, i) => ({
    key: feedKey(photo(i).id), modified: time + (i === 0 ? 1000 : 0),
  }));
  const first = feedPage(items);
  assert.deepEqual(first.entries.map(e => e.id), [0, 9, 8, 7, 6, 5, 4, 3].map(i => photo(i).id));
  assert.ok(first.next);
  const next = feedPage([...items, { key: feedKey(photo(11).id), modified: time + 2000 }], first.next);
  assert.deepEqual(next.entries.map(e => e.id), [photo(2).id, photo(1).id]);
  assert.equal(next.next, null);
});

test('通常の共有リンク・不正な掲載キー・無効な日時は一覧に載せない', () => {
  const modified = Date.now();
  assert.deepEqual(feedPage([
    { key: 'trips/v1/' + photo(1).id + '.json', modified },
    { key: feedKey('../other'), modified },
    { key: feedKey(photo(2).id), modified: NaN },
  ], 'invalid'), { entries: [], next: null });
});
