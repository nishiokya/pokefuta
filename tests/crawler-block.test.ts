import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { GET } from '../src/app/api/crawler-blocked/route';
import robots from '../src/app/robots';

test('止めたクローラーへの 403 は共有キャッシュに載せない', () => {
  const res = GET();
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
});

test('robots.txt でも meta-webindexer を全体で禁止し、リンクカード用のボットは許可したままにする', () => {
  const rules = [robots().rules].flat();
  const groupOf = (ua: string) => rules.find((rule) => [rule.userAgent].flat().includes(ua));
  assert.equal(groupOf('meta-webindexer')?.disallow, '/');
  assert.equal(groupOf('facebookexternalhit')?.allow, '/');
});

test('UA の条件は meta-webindexer だけに当たる', () => {
  const config = readFileSync('next.config.js', 'utf8');
  const value = config.match(/key: 'user-agent', value: '([^']+)'/)?.[1];
  assert.ok(value);
  const re = new RegExp(`^${value}$`);
  assert.match('Mozilla/5.0 (compatible; meta-webindexer/1.1 (+https://developers.facebook.com/))', re);
  for (const ua of ['facebookexternalhit/1.1', 'Googlebot/2.1', 'Mozilla/5.0 (iPhone) [FBAN/FBIOS] Instagram 300.0']) {
    assert.doesNotMatch(ua, re);
  }
});
