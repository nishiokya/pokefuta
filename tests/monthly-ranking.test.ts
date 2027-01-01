import assert from 'node:assert/strict';
import test from 'node:test';
import { pickTopMonth, rankedMonths } from '../src/lib/monthly-ranking';

const both = ['2027-01-01', '2026-12-01'];

test('日本時間の1日から7日までは先月、8日から今月', () => {
  // 日本時間 1/1 00:00 ちょうど（UTC では前年の 12/31）
  assert.deepEqual(pickTopMonth(both, new Date('2026-12-31T15:00:00Z')), { monthStart: '2026-12-01', month: 'last' });
  assert.deepEqual(pickTopMonth(both, new Date('2027-01-07T14:59:59Z')), { monthStart: '2026-12-01', month: 'last' });
  assert.deepEqual(pickTopMonth(both, new Date('2027-01-07T15:00:00Z')), { monthStart: '2027-01-01', month: 'this' });
});

test('出したい月に記録が無ければもう一方の月を出す', () => {
  assert.equal(pickTopMonth(['2027-01-01'], new Date('2027-01-03T00:00:00Z'))?.month, 'this');
  assert.equal(pickTopMonth(['2026-12-01'], new Date('2027-01-20T00:00:00Z'))?.month, 'last');
  assert.equal(pickTopMonth([], new Date('2027-01-20T00:00:00Z')), null);
});

test('記録の無い月の空の行は、順位のある月に数えない', () => {
  const rows = [
    { month_start: '2027-01-01', public_user_id: 'a', place: 1 },
    { month_start: '2027-01-01', public_user_id: 'b', place: 2 },
    { month_start: '2026-12-01', public_user_id: null, place: null },
  ];
  assert.deepEqual(rankedMonths(rows), ['2027-01-01']);
  assert.equal(pickTopMonth(rankedMonths(rows), new Date('2027-01-03T00:00:00Z'))?.month, 'this');
});
