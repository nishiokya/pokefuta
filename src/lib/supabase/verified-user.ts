import type { SupabaseClient, User } from '@supabase/supabase-js';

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
 * 必ずこれを使う（tools/check-session-shared-cache.js が getSession() を禁止する）。
 *
 * 失敗（未ログイン・期限切れ・Auth に届かない）は null。呼び出し側は未ログインとして扱う。
 */
export async function getVerifiedUser(supabase: SupabaseClient<any>): Promise<User | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) return null;
  return data.user;
}
