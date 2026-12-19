import { test } from 'node:test';
import assert from 'node:assert/strict';

// storage は読み込み時に R2 クライアントを作るので、ダミーの設定を先に入れておく（通信はしない）
process.env.R2_ACCESS_KEY_ID ??= 'test';
process.env.R2_SECRET_ACCESS_KEY ??= 'test';
process.env.R2_ENDPOINT ??= 'https://example.invalid';
process.env.R2_PUBLIC_URL ??= 'https://example.invalid';
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'test';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'test';

// 設定を入れてから読み込む（静的 import だと先に評価される）
const load = () => import('../src/lib/ogp-r2-cache');

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const silence = () => {
  const original = console.error;
  console.error = () => {};
  return () => {
    console.error = original;
  };
};

test('R2 への保存が終われば done', async () => {
  const { writeOgpObject } = await load();
  const keys: string[] = [];
  const result = await writeOgpObject('ogp/photo/1/a.jpg', jpeg, 1000, async (key) => {
    keys.push(key);
  });
  assert.equal(result, 'done');
  assert.deepEqual(keys, ['ogp/photo/1/a.jpg']);
});

test('R2 が返ってこなくても期限で諦め、応答を止めない', async () => {
  const { writeOgpObject } = await load();
  const restore = silence();
  try {
    const started = Date.now();
    let signal: AbortSignal | undefined;
    const result = await writeOgpObject('ogp/photo/1/a.jpg', jpeg, 50, (_key, _data, options) => {
      signal = options?.signal;
      return new Promise(() => {});
    });
    assert.equal(result, 'timeout');
    assert.ok(Date.now() - started < 1000);
    // 送信そのものも中断する（応答の後まで続けない）
    assert.equal(signal?.aborted, true);
  } finally {
    restore();
  }
});

test('R2 の保存が失敗しても投げない', async () => {
  const { writeOgpObject } = await load();
  const restore = silence();
  try {
    assert.equal(
      await writeOgpObject('k', jpeg, 1000, async () => {
        throw new Error('R2 down');
      }),
      'failed',
    );
    // 同期的に投げる実装でも同じ
    assert.equal(
      await writeOgpObject('k', jpeg, 1000, (() => {
        throw new Error('sync');
      }) as never),
      'failed',
    );
  } finally {
    restore();
  }
});

test('キーは id ごとのフォルダに入り、パス区切りを含む id は受け付けない', async () => {
  const { ogpCacheKey } = await load();
  assert.match(ogpCacheKey('photo', 'abc-1', ['x']) ?? '', /^ogp\/photo\/abc-1\/[0-9a-f]{24}\.jpg$/);
  assert.equal(ogpCacheKey('photo', '../x', ['x']), null);
});
