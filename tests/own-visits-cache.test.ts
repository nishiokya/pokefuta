import { test } from 'node:test';
import assert from 'node:assert/strict';

class MemoryStorage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
}

let calls = 0;
function setup() {
  calls = 0;
  (globalThis as any).window = { localStorage: new MemoryStorage(), sessionStorage: new MemoryStorage() };
  (globalThis as any).fetch = async () => {
    calls++;
    return { ok: true, json: async () => ({ success: true, visits: [{ id: `v${calls}` }] }) };
  };
}

const load = () => import('../src/lib/own-visits-cache');

test('同じ利用者・同じ URL は2回目を使い回す', async () => {
  setup();
  const { fetchOwnVisitsJson } = await load();
  const a = await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  const b = await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  assert.equal(calls, 1);
  assert.deepEqual(a.body, b.body);
});

test('利用者が違えば読み直す', async () => {
  setup();
  const { fetchOwnVisitsJson } = await load();
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  await fetchOwnVisitsJson('u2', '/api/visits?limit=1000');
  assert.equal(calls, 2);
});

test('invalidateOwnVisits のあとは読み直す', async () => {
  setup();
  const { fetchOwnVisitsJson, invalidateOwnVisits } = await load();
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  invalidateOwnVisits();
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  assert.equal(calls, 2);
});

test('別のタブで世代が変わっていたら読み直す', async () => {
  setup();
  const { fetchOwnVisitsJson } = await load();
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  (globalThis as any).window.localStorage.setItem('pokefuta:own-visits-generation', 'other-tab');
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  assert.equal(calls, 2);
});

test('期限（5分）を過ぎたら読み直す', async () => {
  setup();
  const { fetchOwnVisitsJson } = await load();
  const realNow = Date.now;
  try {
    await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
    Date.now = () => realNow() + 5 * 60 * 1000 + 1;
    await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
    assert.equal(calls, 2);
  } finally {
    Date.now = realNow;
  }
});

test('失敗した応答は保存しない', async () => {
  setup();
  (globalThis as any).fetch = async () => { calls++; return { ok: true, json: async () => ({ success: false }) }; };
  const { fetchOwnVisitsJson } = await load();
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  assert.equal(calls, 2);
});

test('storage が使えなくても毎回読むだけで落ちない', async () => {
  setup();
  const broken = { get length() { throw new Error('denied'); }, key() { throw new Error('denied'); }, getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  (globalThis as any).window = { localStorage: broken, sessionStorage: broken };
  const { fetchOwnVisitsJson, invalidateOwnVisits } = await load();
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  invalidateOwnVisits();
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  assert.equal(calls, 2);
});

test('ownVisitsWrite は書き込みの途中に保存された一覧も、終わったあとに捨てる', async () => {
  setup();
  const { fetchOwnVisitsJson, ownVisitsWrite } = await load();
  let finish!: (v: string) => void;
  const write = ownVisitsWrite(new Promise<string>((resolve) => { finish = resolve; }));
  // 書き込みの途中に（別のタブ相当で）一覧を読んで保存する
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  finish('done');
  assert.equal(await write, 'done');
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  assert.equal(calls, 2);
});

test('ownVisitsWrite は失敗しても捨てる', async () => {
  setup();
  const { fetchOwnVisitsJson, ownVisitsWrite } = await load();
  let fail!: (e: Error) => void;
  const write = ownVisitsWrite(new Promise<never>((_, reject) => { fail = reject; }));
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  fail(new Error('network'));
  await assert.rejects(write);
  await fetchOwnVisitsJson('u1', '/api/visits?limit=1000');
  assert.equal(calls, 2);
});
