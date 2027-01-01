import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { isPublishableWebp, syncPublicImages, type PublicImageDeps } from '../src/lib/public-image-sync';
import { createPublicImageStore } from '../src/lib/storage/public-images';

const chunk = (name: string, size = 4) => {
  const b = Buffer.alloc(8 + size);
  b.write(name, 0, 'latin1');
  b.writeUInt32LE(size, 4);
  return b;
};
const webp = (...chunks: Buffer[]) => Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP', 'latin1'), ...chunks]);
const good = webp(chunk('VP8 ', 32));

/** 台帳と公開バケットの最小の模型。順番と後始末だけを見る（SQL の中身は verify:public-image-copy） */
function fake(sources: Record<string, { public: boolean; body?: Buffer | null }>) {
  const rows = new Map<string, { id: string; state: string; ready: boolean }>();
  const bucket = new Map<string, Buffer>();
  const failed = new Set<string>();
  let seq = 0;
  let clock = 0;
  const hooks: { beforePut?: (id: string) => void; afterPut?: () => void; refuseDelete?: boolean } = {};
  const rpcs: Record<string, (a: any) => unknown> = {
    public_image_doom_invalid: () => {
      let expired = 0;
      for (const r of rows.values()) if (r.state === 'expired') { r.state = 'doomed'; r.ready = true; expired += 1; }
      return [{ expired, invalid: 0 }];
    },
    public_image_doomed: () => [...rows].filter(([, r]) => r.state === 'doomed' && r.ready).map(([key]) => ({ key })),
    public_image_forget: ({ p_keys }) => p_keys.filter((k: string) => rows.delete(k)).length,
    public_image_claim: ({ p_limit }) => Object.keys(sources)
      .filter(id => sources[id].public && !failed.has(id) && ![...rows.values()].some(r => r.id === id && r.state !== 'doomed'))
      .slice(0, p_limit)
      .map(id => {
        const key = `u/${(seq += 1)}.webp`;
        rows.set(key, { id, state: 'copying', ready: false });
        return { key, source_key: id };
      }),
    public_image_finalize: ({ p_key }) => {
      const r = rows.get(p_key)!;
      const ok = r.state === 'copying' && sources[r.id].public;
      r.state = ok ? 'live' : 'doomed';
      r.ready = true;
      return ok;
    },
    public_image_fail: ({ p_key }) => { failed.add(rows.get(p_key)!.id); rows.delete(p_key); },
    public_image_unknown: ({ p_keys }) => p_keys.filter((k: string) => !rows.has(k)).map((key: string) => ({ key })),
    public_image_live: ({ p_after }) => [...rows].filter(([k, r]) => r.state === 'live' && k > p_after).map(([key]) => ({ key })),
    public_image_doom_missing: ({ p_keys }) => { for (const k of p_keys) { rows.get(k)!.state = 'doomed'; } return p_keys.length; },
    public_image_status: () => [{ live: [...rows.values()].filter(r => r.state === 'live').length }],
  };
  const deps: PublicImageDeps = {
    rpc: async (name, args) => rpcs[name](args) as any,
    smallKeyOf: key => key,
    read: async id => (sources[id].body === undefined ? good : sources[id].body!),
    put: async (key, body) => {
      assert.ok(rows.has(key), '台帳に書く前に置いた');
      hooks.beforePut?.(rows.get(key)!.id);
      bucket.set(key, body);
      hooks.afterPut?.();
    },
    remove: async keys => (hooks.refuseDelete ? [] : keys.filter(k => bucket.delete(k) || true)),
    list: async () => ({ keys: [...bucket.keys()] }),
    now: () => (clock += 1),
  };
  const run = (o: Partial<Parameters<typeof syncPublicImages>[1]> = {}) =>
    syncPublicImages(deps, { kinds: [], limit: 50, audit: false, budgetMs: 10_000, ...o });
  return { rows, bucket, hooks, run, sources };
}

test('種類を頼まなければ何も置かない', async () => {
  const f = fake({ a: { public: true } });
  await f.run();
  assert.equal(f.bucket.size, 0);
});

test('公開の物だけを置き、2回目は何もしない', async () => {
  const f = fake({ a: { public: true }, b: { public: false } });
  assert.equal((await f.run({ kinds: ['photo'] })).copied, 1);
  assert.equal((await f.run({ kinds: ['photo'] })).copied, 0);
  assert.equal(f.bucket.size, 1);
});

test('複写している間に非公開になった物は、同じ回で消す', async () => {
  const f = fake({ a: { public: true } });
  f.hooks.beforePut = id => { f.sources[id].public = false; };
  const r = await f.run({ kinds: ['photo'] });
  assert.deepEqual([r.copied, r.withdrawn, r.removed], [0, 1, 1]);
  assert.equal(f.bucket.size, 0);
  assert.equal(f.rows.size, 0);
});

test('置いた直後に落ちても台帳に残り、期限切れの後の回が消す', async () => {
  const f = fake({ a: { public: true } });
  f.hooks.afterPut = () => { throw new Error('crash'); };
  assert.equal((await f.run({ kinds: ['photo'] })).errors, 1);
  assert.equal(f.bucket.size, 1);
  assert.equal(f.rows.size, 1);
  for (const r of f.rows.values()) r.state = 'expired';
  const next = await f.run();
  assert.deepEqual([next.expired, next.removed], [1, 1]);
  assert.equal(f.bucket.size, 0);
});

test('消せなかった物は台帳に残り、次の回にやり直す', async () => {
  const f = fake({ a: { public: true } });
  await f.run({ kinds: ['photo'] });
  for (const r of f.rows.values()) r.state = 'doomed';
  f.hooks.refuseDelete = true;
  const stuck = await f.run();
  assert.deepEqual([stuck.removed, stuck.errors], [0, 1]);
  assert.equal(f.rows.size, 1);
  f.hooks.refuseDelete = false;
  assert.equal((await f.run()).removed, 1);
  assert.equal(f.bucket.size, 0);
});

test('点検は、台帳に無い物を消し、バケットに無い物を作り直しに回す', async () => {
  const f = fake({ a: { public: true }, b: { public: true } });
  await f.run({ kinds: ['photo'] });
  const [lost] = f.bucket.keys();
  f.bucket.delete(lost);
  f.bucket.set('u/stray.webp', good);
  const r = await f.run({ audit: true });
  assert.deepEqual(r.audit, { complete: true, orphans: 1, missing: 1, stuck: 0 });
  assert.equal(f.bucket.has('u/stray.webp'), false);
  assert.equal((await f.run({ kinds: ['photo'] })).copied, 1);
  assert.equal(f.bucket.size, 2);
});

test('台帳に無い物を消せなければ、失敗として返す', async () => {
  const f = fake({});
  f.bucket.set('u/stray.webp', good);
  f.hooks.refuseDelete = true;
  const r = await f.run({ audit: true });
  assert.deepEqual([r.errors, r.audit?.stuck], [1, 1]);
});

test('消し残しがあっても、複写は1組で止まらず続く', async () => {
  const f = fake(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`p${i}`, { public: true }])));
  f.bucket.set('u/stray.webp', good);
  f.hooks.refuseDelete = true;
  assert.equal((await f.run({ kinds: ['photo'], audit: true })).copied, 20);
});

test('元の縮小版が無い・WebP でない・EXIF 付きは置かない', async () => {
  const f = fake({
    none: { public: true, body: null },
    jpeg: { public: true, body: Buffer.alloc(64, 0xff) },
    exif: { public: true, body: webp(chunk('VP8X', 10), chunk('VP8 ', 32), chunk('EXIF', 8)) },
  });
  const r = await f.run({ kinds: ['photo'] });
  assert.equal(r.skipped, 3);
  assert.equal(f.bucket.size, 0);
  assert.equal(isPublishableWebp(good), true);
});

test('鍵が足りなければ動かず、原本と同じバケットは拒む', async () => {
  const env = {
    R2_ENDPOINT: 'https://example.invalid', R2_ACCESS_KEY_ID: 'x', R2_SECRET_ACCESS_KEY: 'x', R2_BUCKET: 'image',
    R2_PUBLIC_IMAGES_ACCESS_KEY_ID: 'y', R2_PUBLIC_IMAGES_SECRET_ACCESS_KEY: 'y',
  };
  assert.equal(createPublicImageStore(env), null);
  assert.throws(() => createPublicImageStore({ ...env, R2_PUBLIC_IMAGES_BUCKET: 'image' }));
  const store = createPublicImageStore({ ...env, R2_PUBLIC_IMAGES_BUCKET: 'pub' })!;
  await assert.rejects(store.put('manhole/image/1.webp', good), /outside/);
  await assert.rejects(store.remove(['manhole/image/1.webp']), /outside/);
});

test('原本の受信が途中で止まっても、時間の上限で抜ける', { timeout: 15_000 }, async () => {
  const server = createServer((_, res) => {
    res.writeHead(200, { 'content-type': 'image/webp', 'content-length': '1000' });
    res.write('RIFF');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  const store = createPublicImageStore({
    R2_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    R2_ACCESS_KEY_ID: 'x', R2_SECRET_ACCESS_KEY: 'x', R2_BUCKET: 'image',
    R2_PUBLIC_IMAGES_BUCKET: 'pub', R2_PUBLIC_IMAGES_ACCESS_KEY_ID: 'y', R2_PUBLIC_IMAGES_SECRET_ACCESS_KEY: 'y',
  })!;
  const started = Date.now();
  try {
    await assert.rejects(store.read('photos/small/a.webp'));
    assert.ok(Date.now() - started < 7_000);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
