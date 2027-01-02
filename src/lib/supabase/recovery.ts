import { createClient } from '@supabase/supabase-js';

/**
 * パスワード再設定だけに使うクライアント。ログイン状態（クッキー）には触らない。
 *
 * 通常のクライアントは PKCE なので、メールのリンクを申し込んだのと別のブラウザ（メールアプリ内など）で
 * 開くと続けられない。確認メールなら確認自体は済むが、再設定では行き止まりになる。
 * implicit ならリンクの # に鍵が入って戻るので、どのブラウザで開いても続けられる。
 */
export const createRecoveryClient = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: {
      flowType: 'implicit',
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: 'pokefuta-recovery',
    },
  });
