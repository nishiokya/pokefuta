type AuthErrorLike = { code?: string; message?: string };

/** 再設定メールのリンクから戻ったときの # を読む。再設定のリンクでなければ null */
export function parseRecoveryHash(hash: string): { access_token: string; refresh_token: string } | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (params.get('type') !== 'recovery' || !access_token || !refresh_token) return null;
  return { access_token, refresh_token };
}

/** 通信の失敗（status なし・0）・混雑・サーバーの障害。リンクが無効なのとは分ける */
export const isTemporaryAuthFailure = (status: number | undefined) => !status || status === 429 || status >= 500;

/** 再設定メールを申し込めなかったとき */
export function getResetRequestErrorMessage({ code, message = '' }: AuthErrorLike): string {
  const msg = message.toLowerCase();
  if (msg.includes('for security purposes'))
    return '再設定メールは少し前に送っています。迷惑メールも含めて受信箱をご確認ください。届いていないときは、1分ほど時間をおいてもう一度お試しください。';
  if (code === 'over_email_send_rate_limit' || msg.includes('rate limit'))
    return 'メールの送信が混み合っています。1時間ほど時間をおいてもう一度お試しください。';
  if (code === 'email_address_invalid' || code === 'validation_failed') return 'メールアドレスの形式をご確認ください。';
  return '再設定メールを送れませんでした。時間をおいてもう一度お試しください。';
}

/** 新しいパスワードを保存できなかったとき */
export function getNewPasswordErrorMessage({ code }: AuthErrorLike): string {
  if (code === 'same_password') return '今のパスワードと同じです。別のパスワードを入力してください。';
  if (code === 'weak_password') return '推測されやすいパスワードです。別のパスワードを入力してください。';
  return 'パスワードを変更できませんでした。時間をおいてもう一度お試しいただくか、ログイン画面から再設定メールを送り直してください。';
}
