import assert from 'node:assert/strict';
import test from 'node:test';
import { homePhoto, loadHomePublicPosts } from '../src/lib/home-feed.ts';
import { createThumbnailLookup } from '../src/lib/thumbnail-presence.ts';
import { photoAiTags, photoObjectPosition } from '../src/lib/photo-ai-tags.ts';

test('トップの統計は静的ファイルの公開写真数だけを使う', async () => {
  for (const [body, expected] of [
    [{ success: true, public_posts: 12345, posts: 20000 }, 12345],
    [{ success: true, posts: 20000 }, null],
    [{ success: false, public_posts: 12345 }, null],
    [{ success: true, public_posts: -1 }, null],
  ] as const) {
    const calls: string[] = [];
    const value = await loadHomePublicPosts(async (url, init) => {
      calls.push(String(url));
      assert.equal(init?.credentials, 'omit');
      return Response.json(body);
    });
    assert.equal(value, expected);
    assert.equal(calls.length, 1);
    assert.match(calls[0], /\/api\/site-stats\.json$/);
  }
  assert.equal(await loadHomePublicPosts(async () => { throw new Error('offline'); }), null);
});

test('軽量版の写真でもタグとトリミング位置を保ち、判定の詳細は送らない', () => {
  const photo = {
    id: '1', is_landscape: false, thumbnail_url: '/api/photo/1?size=small', file_size: 12345,
    ai_tags: { plush: true, night: true, person: true, snow: true, feet: true, autumn: true,
      scene: 'landscape', crop: [0, 0.25, 1, 0.75], scores: [1, 2, 3] },
  };
  const card = homePhoto(photo);
  assert.deepEqual(photoAiTags(card), photoAiTags(photo));
  assert.equal(photoObjectPosition(card.ai_tags), photoObjectPosition(photo.ai_tags));
  assert.equal('file_size' in card, false);
  assert.equal('scores' in card.ai_tags, false);
  assert.deepEqual(photoAiTags(homePhoto({ ...photo, ai_tags: null })), []);
});

test('記録済みの縮小版だけ確認を省略し、別のキーは信用しない', async () => {
  const lookup = createThumbnailLookup();
  const calls: string[] = [];
  const check = async (key: string) => { calls.push(key); return false; };
  assert.equal(await lookup('small/1', 'small/1', check), true);
  assert.equal(await lookup('small/2', 'small/1', check), false);
  assert.deepEqual(calls, ['small/2']);
});

test('古い写真は同時確認を1回にまとめる。失敗や未生成は覚えず、成功後も期限が来たら再確認', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const lookup = createThumbnailLookup();
  let calls = 0;
  const check = async () => ++calls >= 2;
  await assert.rejects(lookup('key', null, async () => { throw new Error('offline'); }));
  assert.equal(await lookup('key', null, check), false);
  assert.deepEqual(await Promise.all([lookup('key', null, check), lookup('key', null, check)]), [true, true]);
  assert.equal(await lookup('key', null, check), true);
  assert.equal(calls, 2);
  t.mock.timers.tick(3600001);
  assert.equal(await lookup('key', null, check), true);
  assert.equal(calls, 3);
});
