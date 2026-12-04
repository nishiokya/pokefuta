import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { authUnavailableResponse, getVerifiedUser, verifyUser } from '../src/lib/supabase/verified-user';

// 本物の SDK に、Auth の応答だけ差し替えた fetch を渡す。
// verifyUser() が見るのは getUser() が返す error の種類なので、SDK がその応答を
// どの error に変えるかまで含めて確かめる。
function clientWithAuthResponse(status: number, body: unknown, opts: { throws?: boolean } = {}) {
  const fetchStub = async () => {
    if (opts.throws) throw new TypeError('fetch failed');
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const real = createClient('https://example.supabase.co', 'anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchStub as typeof fetch },
  });
  // 有効期限内のセッションが残っている状態として、トークンを渡して問い合わせる
  return {
    auth: { getUser: () => real.auth.getUser('access-token') },
  } as unknown as SupabaseClient<any>;
}

const user = { id: 'u1', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' };

test('Auth が本人を返せば user', async () => {
  const r = await verifyUser(clientWithAuthResponse(200, user));
  assert.equal(r.user?.id, 'u1');
  assert.equal(r.unavailable, false);
});

test('Auth の 503・502・504 は一時障害（未ログインにしない）', async () => {
  for (const status of [502, 503, 504]) {
    const r = await verifyUser(clientWithAuthResponse(status, { message: 'unavailable' }));
    assert.equal(r.user, null);
    assert.equal(r.unavailable, true, `status ${status}`);
  }
});

test('Auth の 500 も一時障害', async () => {
  const r = await verifyUser(clientWithAuthResponse(500, { message: 'boom' }));
  assert.equal(r.unavailable, true);
});

test('Auth の 429（レート制限）も一時障害', async () => {
  const r = await verifyUser(
    clientWithAuthResponse(429, { code: 'over_request_rate_limit', message: 'rate limited' })
  );
  assert.equal(r.user, null);
  assert.equal(r.unavailable, true);
});

test('Auth に届かない（通信失敗）は一時障害', async () => {
  const r = await verifyUser(clientWithAuthResponse(0, null, { throws: true }));
  assert.equal(r.unavailable, true);
});

test('期限切れ・不正なトークン（401/403）は未ログイン', async () => {
  for (const status of [401, 403]) {
    const r = await verifyUser(
      clientWithAuthResponse(status, { code: 'bad_jwt', message: 'invalid JWT' })
    );
    assert.equal(r.user, null);
    assert.equal(r.unavailable, false, `status ${status}`);
  }
});

test('セッションが無ければ未ログイン（Auth に問い合わせない）', async () => {
  const real = createClient('https://example.supabase.co', 'anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (async () => {
        throw new Error('呼ばれないはず');
      }) as typeof fetch,
    },
  });
  const r = await verifyUser(real);
  assert.deepEqual(r, { user: null, unavailable: false });
});

test('getVerifiedUser は任意ログインの読み取り用: 一時障害でも null', async () => {
  assert.equal(await getVerifiedUser(clientWithAuthResponse(503, {})), null);
});

test('一時障害の応答は再試行できる 503 で、共有キャッシュさせない', async () => {
  const res = authUnavailableResponse();
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('Retry-After'), '5');
  assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
  const body = await res.json();
  assert.equal(body.code, 'auth_unavailable');
});
