import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyBulkPhotos,
  countNewManholes,
  findNearestManholeAnyDistance,
  isUncertainSendFailure,
  jstDayKey,
} from '../src/lib/bulk-upload.ts';

// 1度の緯度 ≒ 111km。0.0001度 ≒ 11m
const A = { id: 1, latitude: 35.0, longitude: 135.0 };
const B = { id: 2, latitude: 35.1, longitude: 135.1 };
const manholes = [A, B];

const at = (iso: string) => new Date(iso);

test('日本時間の日付で区切る（UTC では前日でも JST の日付になる）', () => {
  assert.equal(jstDayKey(at('2026-03-08T16:30:00Z')), '2026-03-09');
  assert.equal(jstDayKey(at('2026-03-08T14:59:00Z')), '2026-03-08');
});

test('最寄りの蓋は距離の上限なしで返す', () => {
  const near = findNearestManholeAnyDistance(35.0011, 135.0, manholes);
  assert.equal(near?.manhole.id, 1);
  assert.ok(near && near.distanceM > 100 && near.distanceM < 140);
  assert.equal(findNearestManholeAnyDistance(35, 135, []), null);
});

test('GPS なし・50m 超・投稿できる写真に振り分け、蓋 × 日でまとめる', () => {
  const result = classifyBulkPhotos(
    [
      { id: 'p1', latitude: 35.0001, longitude: 135.0, shotAt: at('2026-03-09T05:00:00Z') },
      { id: 'p2', latitude: 35.0002, longitude: 135.0, shotAt: at('2026-03-09T04:59:00Z') },
      { id: 'p3', latitude: 35.0, longitude: 135.0, shotAt: at('2026-03-10T05:00:00Z') },
      { id: 'p4', latitude: 35.0011, longitude: 135.0, shotAt: at('2026-03-09T05:00:00Z') },
      { id: 'p5', shotAt: at('2026-03-09T05:00:00Z') },
    ],
    manholes,
    []
  );
  assert.deepEqual(result.noGps, ['p5']);
  assert.equal(result.far.length, 1);
  assert.equal(result.far[0].photoId, 'p4');
  assert.equal(result.far[0].nearest?.manhole.id, 1);

  assert.equal(result.groups.length, 2);
  const [first, second] = result.groups;
  // 撮影の古い順。グループ内も撮影順
  assert.equal(first.key, '1:2026-03-09');
  assert.deepEqual(first.photoIds, ['p2', 'p1']);
  assert.equal(first.firstShotAt.toISOString(), '2026-03-09T04:59:00.000Z');
  assert.equal(second.key, '1:2026-03-10');
  // 同じ蓋が2日あっても「初めて」は早い日だけ
  assert.equal(first.isNewManhole, true);
  assert.equal(second.isNewManhole, false);
  assert.equal(result.statusById.p1, 'ok');
  assert.equal(result.statusById.p4, 'far');
  assert.equal(result.statusById.p5, 'no_gps');
});

test('同じ蓋・同じ日（日本時間）の自分の訪問があれば投稿済みにし、写真を足す先を持つ', () => {
  const result = classifyBulkPhotos(
    [
      { id: 'p1', latitude: 35.0, longitude: 135.0, shotAt: at('2026-03-09T01:00:00Z') },
      { id: 'p2', latitude: 35.1, longitude: 135.1, shotAt: at('2026-03-09T02:00:00Z') },
    ],
    manholes,
    [
      // JST では 2026-03-09 09:30。UTC の日付は同じだが、日本時間で比べていることを見る
      { id: 'v-old', manhole_id: 1, shot_at: '2026-03-09T00:30:00Z', is_public: false },
      // 別の日の訪問は「投稿済み」にしないが、蓋は「初めて」ではなくなる
      { id: 'v-other-day', manhole_id: 2, shot_at: '2026-03-01T00:00:00Z', is_public: true },
    ]
  );
  const g1 = result.groups.find((g) => g.manhole.id === 1)!;
  const g2 = result.groups.find((g) => g.manhole.id === 2)!;
  assert.equal(g1.existingVisitId, 'v-old');
  // 足した写真は足す先の公開設定に従うので、画面で出すために持つ
  assert.equal(g1.existingVisitIsPublic, false);
  assert.equal(result.statusById.p1, 'posted');
  assert.equal(g2.existingVisitId, null);
  assert.equal(result.statusById.p2, 'ok');
  assert.equal(g2.isNewManhole, false);
});

test('日本時間の日付またぎ: UTC で同じ日でも JST で別の日なら投稿済みにしない', () => {
  const result = classifyBulkPhotos(
    [{ id: 'p1', latitude: 35.0, longitude: 135.0, shotAt: at('2026-03-09T16:00:00Z') }], // JST 3/10 01:00
    manholes,
    [{ id: 'v1', manhole_id: 1, shot_at: '2026-03-09T01:00:00Z', is_public: true }] // JST 3/9 10:00
  );
  assert.equal(result.groups[0].existingVisitId, null);
});

test('新しく集めた蓋は、送れた訪問だけで数える', () => {
  const { groups, newManholeIds } = classifyBulkPhotos(
    [
      { id: 'p1', latitude: 35.0, longitude: 135.0, shotAt: at('2026-03-09T01:00:00Z') },
      { id: 'p2', latitude: 35.1, longitude: 135.1, shotAt: at('2026-03-09T02:00:00Z') },
    ],
    manholes,
    []
  );
  assert.equal(countNewManholes(groups, newManholeIds, new Set(['1:2026-03-09', '2:2026-03-09'])), 2);
  assert.equal(countNewManholes(groups, newManholeIds, new Set(['1:2026-03-09'])), 1);
});

test('初めての蓋は、「初めて」が付いた早い日が送れなくても、後の日が送れれば数える', () => {
  const { groups, newManholeIds } = classifyBulkPhotos(
    [
      { id: 'p1', latitude: 35.0, longitude: 135.0, shotAt: at('2026-03-09T01:00:00Z') },
      { id: 'p2', latitude: 35.0, longitude: 135.0, shotAt: at('2026-03-10T01:00:00Z') },
    ],
    manholes,
    []
  );
  assert.equal(groups[0].isNewManhole, true);
  assert.equal(groups[1].isNewManhole, false);
  assert.equal(countNewManholes(groups, newManholeIds, new Set(['1:2026-03-10'])), 1);
});

test('50m の判定は丸める前の距離で行う（サーバーと同じ）', () => {
  // 0.000452度 ≒ 50.26m。丸めると 50m になり、以前は投稿できる側に入っていた
  const result = classifyBulkPhotos(
    [{ id: 'p1', latitude: 35.000452, longitude: 135.0, shotAt: at('2026-03-09T01:00:00Z') }],
    manholes,
    []
  );
  assert.equal(result.statusById.p1, 'far');
  assert.equal(result.far[0].nearest?.distanceM, 50);
});

test('保存されたか分からない失敗: 5xx と読めない成功応答。auth_unavailable は保存前の失敗なので外す', () => {
  assert.equal(isUncertainSendFailure(500, false, { success: false, error: 'x' }), true);
  assert.equal(isUncertainSendFailure(502, false, null), true);
  assert.equal(isUncertainSendFailure(503, false, { success: false, code: 'auth_unavailable' }), false);
  assert.equal(isUncertainSendFailure(503, false, { success: false, code: 'other' }), true);
  assert.equal(isUncertainSendFailure(400, false, { success: false }), false);
  assert.equal(isUncertainSendFailure(401, false, null), false);
  assert.equal(isUncertainSendFailure(200, true, null), true);
  assert.equal(isUncertainSendFailure(200, true, { success: false }), false);
});

test('移設された蓋（184 高千穂）は、移設より前に撮った写真なら移設前の位置でも見つかる', () => {
  const takachiho = { id: 184, latitude: 32.70837, longitude: 131.300445 }; // 移設先
  const other = { id: 999, latitude: 32.70837, longitude: 131.300445 }; // 移設前の位置を持たない蓋
  const before = new Date('2026-12-01T10:00:00+09:00');
  const after = new Date('2026-12-25T10:00:00+09:00');
  // 移設前の場所（三田井1099-1）の近く
  const near = findNearestManholeAnyDistance(32.707760, 131.305900, [takachiho], before);
  assert.equal(near?.manhole.id, 184);
  assert.ok((near?.distanceM ?? Infinity) < 5);
  // 移設の後に撮った写真・撮影日時の無い写真・別の蓋は、今の位置だけで測る
  for (const [m, shotAt] of [[takachiho, after], [takachiho, undefined], [other, before]] as const) {
    const far = findNearestManholeAnyDistance(32.707760, 131.305900, [m], shotAt);
    assert.ok((far?.distanceM ?? 0) > 400);
  }
});
