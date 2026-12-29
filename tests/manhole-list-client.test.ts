import assert from 'node:assert/strict';
import test from 'node:test';
import {
  API_MANHOLES_URL,
  STATIC_MANHOLES_URL,
  fetchAllManholes,
  fetchHomeSnapshot,
  pickManholesWithoutPhotos,
} from '../src/lib/manhole-list-client';
import type { SnapshotManhole } from '../src/lib/manhole-snapshot';

const manhole = (id: number, photoCount = 0) =>
  ({ id, title: `蓋${id}`, photo_count: photoCount }) as unknown as SnapshotManhole;

const ok = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

const snapshot = (manholes: SnapshotManhole[]) => ({
  success: true,
  generated_at: '2026-10-03T00:00:00Z',
  total: manholes.length,
  with_photos: manholes.filter((m) => m.photo_count > 0).length,
  manholes,
});

function recorder(routes: Record<string, () => Promise<Response>>) {
  const calls: string[] = [];
  const fetchImpl = async (url: string) => {
    calls.push(url);
    const route = routes[url];
    if (!route) throw new Error(`unexpected fetch ${url}`);
    return route();
  };
  return { calls, fetchImpl };
}

test('静的スナップショットが読めれば /api/manholes を呼ばない', async () => {
  const { calls, fetchImpl } = recorder({
    [STATIC_MANHOLES_URL]: async () => ok(snapshot([manhole(1), manhole(3, 2), manhole(2)])),
  });
  const data = await fetchAllManholes(fetchImpl);
  assert.equal(data?.source, 'static');
  assert.deepEqual(calls, [STATIC_MANHOLES_URL]);
  // /api/manholes と同じ id 降順
  assert.deepEqual(data?.manholes.map((m) => m.id), [3, 2, 1]);
  assert.equal(data?.total, 3);
  assert.equal(data?.with_photos, 1);
});

for (const [label, staticRoute] of [
  ['HTTP エラー', async () => new Response('down', { status: 503 })],
  ['通信エラー', async () => { throw new TypeError('Failed to fetch'); }],
  ['success が false', async () => ok({ success: false, error: 'bake failed' })],
  ['manholes が配列でない', async () => ok({ success: true, manholes: null })],
  ['JSON でない', async () => new Response('<html>', { status: 200 })],
] as const) {
  test(`静的スナップショットが${label}なら /api/manholes に戻る`, async () => {
    const { calls, fetchImpl } = recorder({
      [STATIC_MANHOLES_URL]: staticRoute,
      [API_MANHOLES_URL]: async () => ok(snapshot([manhole(5)])),
    });
    const data = await fetchAllManholes(fetchImpl);
    assert.equal(data?.source, 'api');
    assert.deepEqual(calls, [STATIC_MANHOLES_URL, API_MANHOLES_URL]);
    assert.deepEqual(data?.manholes.map((m) => m.id), [5]);
  });
}

test('静的スナップショットが応答しなければタイムアウトして /api/manholes に戻る', async () => {
  const calls: string[] = [];
  const fetchImpl = (url: string, init?: RequestInit) => {
    calls.push(url);
    if (url === API_MANHOLES_URL) return Promise.resolve(ok(snapshot([manhole(7)])));
    // abort されるまで返らない
    return new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  };
  const started = Date.now();
  const data = await fetchAllManholes(fetchImpl);
  assert.equal(data?.source, 'api');
  assert.deepEqual(calls, [STATIC_MANHOLES_URL, API_MANHOLES_URL]);
  assert.ok(Date.now() - started < 5000);
});

for (const [label, total] of [
  ['欠落', undefined],
  ['文字列', '482'],
  ['null', null],
] as const) {
  test(`total が${label}なら補完せずそのまま渡す（投稿画面の契約違反検知を生かす）`, async () => {
    const body: Record<string, unknown> = { success: true, manholes: [manhole(1)] };
    if (total !== undefined) body.total = total;
    const { fetchImpl } = recorder({ [STATIC_MANHOLES_URL]: async () => ok(body) });
    const data = await fetchAllManholes(fetchImpl);
    assert.equal(data?.total, total);
  });
}

test('両方とも取れなければ null', async () => {
  const { fetchImpl } = recorder({
    [STATIC_MANHOLES_URL]: async () => new Response('down', { status: 503 }),
    [API_MANHOLES_URL]: async () => new Response('down', { status: 503 }),
  });
  assert.equal(await fetchAllManholes(fetchImpl), null);
});

test('写真がない蓋を新しい順に limit 件（filter の後で slice）', () => {
  const list = [manhole(1), manhole(9, 3), manhole(4), manhole(8), manhole(2, 1), manhole(6)];
  assert.deepEqual(pickManholesWithoutPhotos(list, 3).map((m) => m.id), [8, 6, 4]);
  assert.deepEqual(pickManholesWithoutPhotos(list, 12).map((m) => m.id), [8, 6, 4, 1]);
});

test('トップの補助表示は静的一覧が失敗しても全件 API を呼ばない', async () => {
  const { calls, fetchImpl } = recorder({
    [STATIC_MANHOLES_URL]: async () => new Response('down', { status: 503 }),
  });
  assert.deepEqual(await Promise.all([fetchHomeSnapshot(fetchImpl), fetchHomeSnapshot(fetchImpl)]), [null, null]);
  assert.deepEqual(calls, [STATIC_MANHOLES_URL]);
});

test('トップは低優先度で静的一覧を読み、募集欄と代表写真に必要なデータを残す', async () => {
  const data = await fetchHomeSnapshot(async (url, init) => {
    assert.equal(url, STATIC_MANHOLES_URL);
    assert.equal(init?.priority, 'low');
    return ok(snapshot([manhole(1), { ...manhole(2, 1), cover: { photo_id: 'cover-2' } }]));
  });
  assert.deepEqual(data?.manholes[0].cover, { photo_id: 'cover-2' });
  assert.deepEqual(pickManholesWithoutPhotos(data?.manholes ?? [], 12).map(m => m.id), [1]);
});
