import { NextResponse } from 'next/server';
import { isAuthRetryableFetchError, type SupabaseClient, type User } from '@supabase/supabase-js';

/**
 * サーバーで「いまログインしているのは誰か」を確かめる。
 *
 * `auth.getSession()` の `session.user` はクッキーの中身をそのまま返すだけで、
 * 署名を検証しない。利用者は自分のクッキーを自由に書き換えられるので、
 * その user ID を本人確認・持ち主の判定に使うと、他人になりすませる
 * （例: 写真削除は持ち主の照合を通ったあと、DB より先に R2 の実体を消す）。
 *
 * `auth.getUser()` は access token を Supabase Auth に問い合わせて確かめた
 * user を返す。サーバー（Route Handler・Server Component）で本人を扱うときは
 * 必ずこれを使う（tools/check-server-verified-user.js が getSession() を禁止する）。
 *
 * 使い分け:
 * - ログイン必須の処理（書き込み・本人の一覧）は verifyUser()。Auth に届かないときは
 *   `unavailable: true` を返すので、authUnavailableResponse()（503）で止める。
 *   未ログイン扱いの 401 にすると、画面がログインし直しへ誘導してしまう。
 * - ログインしていなくても見られる読み取り（本人なら追加で見せるだけ）は getVerifiedUser()。
 *   Auth に届かないときも null（未ログインと同じ、見せる範囲が狭いほう）に倒す。
 */

export type VerifyUserResult =
  | { user: User; unavailable: false }
  | { user: null; unavailable: boolean };

/**
 * Auth の一時障害（通信失敗・5xx・429）か。期限切れ・不正なトークン・未ログインは含めない。
 * SDK は 5xx の多くを AuthRetryableFetchError にするが、429（レート制限）は AuthApiError の
 * まま返すので、status でも見る。
 */
function isAuthUnavailable(error: unknown): boolean {
  if (isAuthRetryableFetchError(error)) return true;
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && (status === 429 || status >= 500);
}

export async function verifyUser(supabase: SupabaseClient<any>): Promise<VerifyUserResult> {
  let result: Awaited<ReturnType<SupabaseClient<any>['auth']['getUser']>>;
  try {
    result = await supabase.auth.getUser();
  } catch (error) {
    // getUser() は普段は error を返すだけだが、投げたときも本人と確かめられていない
    console.error('Supabase Auth getUser threw:', error);
    return { user: null, unavailable: true };
  }
  const { data, error } = result;
  if (error) {
    if (isAuthUnavailable(error)) {
      console.error('Supabase Auth unavailable:', error);
      return { user: null, unavailable: true };
    }
    return { user: null, unavailable: false };
  }
  if (!data?.user) return { user: null, unavailable: false };
  return { user: data.user, unavailable: false };
}

/** ログインしていなくても見られる読み取り用。失敗はすべて null（未ログイン扱い）。 */
export async function getVerifiedUser(supabase: SupabaseClient<any>): Promise<User | null> {
  return (await verifyUser(supabase)).user;
}

/** Auth に届かないときの応答。セッション切れ（401）と区別し、再試行できる 503 で返す。 */
export function authUnavailableResponse() {
  return NextResponse.json(
    {
      success: false,
      code: 'auth_unavailable',
      error: 'ログイン状態を確かめられませんでした。少し待ってからもう一度お試しください',
    },
    {
      status: 503,
      headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '5' },
    }
  );
}
