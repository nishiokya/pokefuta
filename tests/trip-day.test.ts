import assert from 'node:assert/strict';
import test from 'node:test';
import { tripDay, tripRange, publicTripDays } from '../src/lib/trip-day';

test('trip card uses the shooting day in Japan', () => {
  assert.equal(tripDay('2026-12-31T15:00:00Z'), '2027-01-01');
  assert.deepEqual(tripRange('2024-02-29'), {start:'2024-02-28T15:00:00.000Z',end:'2024-02-29T15:00:00.000Z'});
  for (const invalid of ['2026-02-29', '', '2026-11-31', '2026-12-01Z']) assert.equal(tripRange(invalid), null);
});

test('only distinct public dates with a lid are offered, newest first', () => {
  const v = {shot_at:'2026-10-01T00:00:00Z', is_public:true, manhole_id:2};
  assert.deepEqual(publicTripDays([v,v,{...v, shot_at:'2026-10-01T15:00:00Z'},
    {...v,shot_at:'2026-11-01',is_public:false},{...v,shot_at:'2026-11-02',manhole_id:null},
    {...v,shot_at:'2026-11-03',is_public:undefined}]), ['2026-10-02','2026-10-01']);
});
