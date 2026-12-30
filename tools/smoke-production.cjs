#!/usr/bin/env node
// 本番への書き込み・ログイン・セッションCookieを一切行わない軽量スモークテスト。
const assert = require('node:assert/strict');

const base = process.env.SMOKE_BASE_URL || 'https://pokefuta.com';
const origin = new URL(base);
if (origin.protocol !== 'https:' || !['pokefuta.com', 'www.pokefuta.com'].includes(origin.hostname)) {
  throw new Error('SMOKE_BASE_URL must be the production HTTPS pokefuta.com origin');
}
const timeoutMs = 12000;
async function check(path, { expectedStatuses = [200], privateCache = false } = {}) {
  const url = new URL(path, origin);
  const res = await fetch(url, {
    redirect: 'manual',
    headers: { 'User-Agent': 'pokefuta-readonly-smoke/1.0', 'Cache-Control': 'no-cache' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  assert.ok(expectedStatuses.includes(res.status), `${path}: HTTP ${res.status}`);
  const cache = res.headers.get('cache-control') || '';
  const setCookie = res.headers.get('set-cookie');
  if (privateCache) {
    assert.match(cache, /(?:^|,)\s*private\b/i, `${path}: missing private Cache-Control`);
    assert.match(cache, /(?:^|,)\s*no-store\b/i, `${path}: missing no-store Cache-Control`);
  }
  // CDN共有キャッシュの応答にSet-Cookieがあればセッション混入リスク。
  if (/(?:^|,)\s*(?:public|s-maxage\s*=)/i.test(cache)) {
    assert.equal(setCookie, null, `${path}: shared-cache response has Set-Cookie`);
  }
  console.log(`PASS ${path}: HTTP ${res.status}; cache=${cache || '(none)'}`);
  return res;
}
(async () => {
  await check('/');
  await check('/login');
  await check('/upload', { expectedStatuses: [307, 308], privateCache: true });
  await check('/design-manholes/new', { expectedStatuses: [200, 307, 308], privateCache: true });
  console.log('Production read-only smoke passed');
})().catch(e => { console.error('Production smoke FAILED:', e.message); process.exitCode = 1; });
