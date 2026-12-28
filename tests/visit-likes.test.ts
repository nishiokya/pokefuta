import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '../src/types/database.ts';
import { loadLikeGallery } from '../src/lib/load-like-gallery.ts';
import { likeMonths, rankPhotos, summarizeLikes, type Reaction } from '../src/lib/like-gallery.ts';
import assert from 'node:assert/strict';
import {
  MAX_VISIT_LIKES_PER_REQUEST,
  loadVisitLikeState,
  parseVisitIds,
  setVisitLikesFetcherForTest,
} from '../src/lib/visit-likes.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('ids は uuid だけを小文字・重複なしで読む', () => {
  assert.deepEqual(parseVisitIds(null), []);
  assert.deepEqual(
    parseVisitIds(`${uuid(1).toUpperCase()}, ${uuid(1)},not-a-uuid,,${uuid(2)}`),
    [uuid(1), uuid(2)]
  );
});

test('同じ描画の間の依頼は1回のリクエストにまとめ、上限ごとに分ける', async () => {
  const urls: string[] = [];
  setVisitLikesFetcherForTest(async (url) => {
    urls.push(url);
    const ids = decodeURIComponent(url.split('ids=')[1]).split(',');
    const likes = Object.fromEntries(ids.map((id) => [id, { likes: 2, userLiked: id === uuid(1) }]));
    return new Response(JSON.stringify({ success: true, likes }), { status: 200 });
  });
  try {
    const count = MAX_VISIT_LIKES_PER_REQUEST + 1;
    const states = await Promise.all(Array.from({ length: count }, (_, i) => loadVisitLikeState(uuid(i + 1))));
    assert.equal(urls.length, 2);
    assert.deepEqual(states[0], { likes: 2, userLiked: true });
    assert.deepEqual(states[1], { likes: 2, userLiked: false });
  } finally {
    setVisitLikesFetcherForTest(null);
  }
});

test('返ってこなかった訪問と失敗は null', async () => {
  setVisitLikesFetcherForTest(async () => new Response(JSON.stringify({ success: true, likes: {} }), { status: 200 }));
  try {
    assert.equal(await loadVisitLikeState(uuid(9)), null);
  } finally {
    setVisitLikesFetcherForTest(null);
  }
  setVisitLikesFetcherForTest(async () => {
    throw new Error('network');
  });
  try {
    assert.equal(await loadVisitLikeState(uuid(9)), null);
  } finally {
    setVisitLikesFetcherForTest(null);
  }
});


function reaction(n: number, sender = 'viewer'): Reaction {
  return {
    visit_id: uuid(n), user_id: sender, created_at: '2026-12-01',
    visit: {
      user_id: 'author', manhole_id: n, photo: [{ id: uuid(n) }, { id: uuid(n + 20) }],
      manhole: { prefecture: '北海道', municipality: '函館' },
    },
  };
}

test('週間は本人を除き訪問単位で集計。同数なら新着順で、ユーザーIDを返さない', () => {
  const data = summarizeLikes([reaction(3, 'author'), reaction(2), reaction(1), reaction(3), reaction(3, 'other')], 'weekly');
  assert.equal(data.total, 4);
  assert.deepEqual(data.cards.map(c => [c.manholeId, c.count]), [[3, 2], [2, 1], [1, 1]]);
  assert.equal(JSON.stringify(data).includes('user_id'), false);
});

test('受信は最新6投稿と全件の合計、送信は自分へのいいねも含め一覧に残す', () => {
  const rows = Array.from({ length: 9 }, (_, i) => reaction(i));
  rows[0].visit.photo = [];
  rows.unshift(reaction(10, 'author'));
  const received = summarizeLikes(rows, 'received');
  assert.equal(received.total, 8);
  assert.deepEqual(received.cards.map(c => c.manholeId), [1, 2, 3, 4, 5, 6]);
  assert.equal(summarizeLikes(rows, 'sent').cards.length, 9);
  assert.deepEqual(summarizeLikes([], 'weekly'), { total: 0, cards: [] });
});

test('個人一覧は本人の送受信に限定し、週間を含む全画面で公開写真だけを取得する', async () => {
  const requests: URL[] = [];
  const client = createClient<Database>('https://example.invalid', 'fake', {
    global: { fetch: async input => {
      requests.push(new URL(String(input)));
      return Response.json([]);
    } },
  });
  await loadLikeGallery(client, { view: 'received', userId: uuid(1) });
  await loadLikeGallery(client, { view: 'sent', userId: uuid(2) });
  await loadLikeGallery(client, { view: 'weekly' });
  const [received, sent, weekly] = requests.map(request => request.searchParams);
  for (const query of [received, sent, weekly]) {
    assert.equal(query.get('visit.is_public'), 'eq.true');
    assert.equal(query.get('visit.photo.limit'), '1');
  }
  assert.equal(received.get('visit.user_id'), 'eq.' + uuid(1));
  assert.equal(received.get('user_id'), 'neq.' + uuid(1));
  assert.equal(sent.get('user_id'), 'eq.' + uuid(2));
  assert.match(weekly.get('created_at') ?? '', /^gte\./);
});

test('月間の境界は年越しも日本時間の月初', () => {
  assert.deepEqual(likeMonths(new Date('2026-12-31T15:00:00Z')), {
    last: '2026-11-30T15:00:00.000Z',
    current: '2026-12-31T15:00:00.000Z',
    next: '2027-01-31T15:00:00.000Z',
  });
});

test('月間いいねは本人を除き、同数は同順位。上限30件で個人IDは含めない', () => {
  const photos = rankPhotos([reaction(1), reaction(2), reaction(3), reaction(2, 'other'), reaction(1, 'other'), reaction(3, 'author')]);
  assert.deepEqual(photos.map(p => p.rank), [1, 1, 3]);
  // いいねの保存先は代表写真のIDとは別の訪問ID。
  const item = reaction(4);
  item.visit.photo[0].id = uuid(20);
  const [card] = rankPhotos([item]);
  assert.equal(card.visitId, uuid(4));
  assert.equal(card.photoId, uuid(20));
  assert.equal(JSON.stringify(photos).includes('user_id'), false);
  assert.equal(rankPhotos(Array.from({ length: 35 }, (_, i) => reaction(i))).length, 30);
});
