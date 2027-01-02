/**
 * 新規登録の失敗を、次に何をすればよいか分かる日本語にする。
 *
 * 確認メールの制限は2種類あり、Supabase はどちらも code = over_email_send_rate_limit で返すので、文で見分ける。
 * - 同じ人が1分以内にもう一度押した（For security purposes, ... after N seconds）。最初の確認メールは送信済み
 * - サイト全体の1時間の上限に当たった（email rate limit exceeded）。確認メールは送られていない
 */
export function getSignupErrorMessage({ code, message = '' }: { code?: string; message?: string }): string {
  const msg = message.toLowerCase();
  if (msg.includes('already registered'))
    return 'このメールアドレスはすでに登録済みです。ログインタブからお試しください。';
  if (msg.includes('for security purposes'))
    return '確認メールは少し前に送っています。迷惑メールも含めて受信箱をご確認ください。届いていないときは、1分ほど時間をおいてもう一度お試しいただくか、上のGoogleかAppleで登録してください。';
  if (code === 'over_email_send_rate_limit' || msg.includes('rate limit'))
    return '確認メールの送信が混み合っています。上のGoogleかAppleで登録していただくか、1時間ほど時間をおいてもう一度お試しください。';
  return message || '登録に失敗しました';
}
