'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Lock } from 'lucide-react';
import { createRecoveryClient } from '@/lib/supabase/recovery';
import { getNewPasswordErrorMessage, isTemporaryAuthFailure, parseRecoveryHash } from '@/lib/password-reset';

type Status = 'checking' | 'ready' | 'invalid' | 'unavailable';

export default function ResetPasswordPage() {
  const clientRef = useRef<ReturnType<typeof createRecoveryClient> | null>(null);
  const tokensRef = useRef<ReturnType<typeof parseRecoveryHash>>(null);
  const [status, setStatus] = useState<Status>('checking');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openSession = useCallback(async () => {
    const client = clientRef.current;
    const tokens = tokensRef.current;
    if (!client || !tokens) {
      setStatus('invalid');
      return;
    }
    setStatus('checking');
    try {
      const { data, error: sessionError } = await client.auth.setSession(tokens);
      if (data.user && !sessionError) {
        setEmail(data.user.email ?? '');
        setStatus('ready');
        return;
      }
      setStatus(isTemporaryAuthFailure(sessionError?.status) ? 'unavailable' : 'invalid');
    } catch {
      setStatus('unavailable');
    }
  }, []);

  useEffect(() => {
    // 開発時は effect が2回走る。# は1回目で消すので、2回目は何もしない
    if (clientRef.current) return;
    clientRef.current = createRecoveryClient();
    tokensRef.current = parseRecoveryHash(window.location.hash);
    // リンクの鍵をアドレスバーと履歴に残さない
    window.history.replaceState(window.history.state, '', window.location.pathname);
    openSession();
  }, [openSession]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = clientRef.current;
    if (!client) return;
    setError(null);
    if (password.length < 8) {
      setError('パスワードは8文字以上で入力してください');
      return;
    }
    setSaving(true);
    try {
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError) throw updateError;
      // 再設定のための一時的なログインだけを終える。ここで失敗してもパスワードは変わっている
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
      window.location.replace('/login?mode=login&from=password_reset');
    } catch (err: any) {
      setError(getNewPasswordErrorMessage(err ?? {}));
      setSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#F6EEDC] px-4 py-10">
      <div className="mx-auto flex max-w-md flex-col gap-4 rounded-2xl border border-[#8C6A4A]/20 bg-[#FFF7E5] p-5">
        <h1 className="text-lg font-extrabold text-[#2A2A2A]">パスワードの再設定</h1>

        {status === 'checking' && <p className="text-sm text-[#6A4D36]">リンクを確認しています…</p>}

        {status === 'unavailable' && (
          <>
            <p role="alert" className="text-sm leading-relaxed text-[#6A4D36]">
              通信がうまくいかず、リンクを確認できませんでした。この画面を閉じずに、少し待ってからもう一度お試しください。
            </p>
            {/* メールのリンクは1回しか使えないので、開き直しではなくここで試し直す */}
            <button
              type="button"
              onClick={openSession}
              className="rounded-xl bg-[#7B63A8] px-4 py-3 text-center text-sm font-bold text-white hover:bg-[#6A5299] transition"
            >
              もう一度試す
            </button>
          </>
        )}
        {status === 'invalid' && (
          <p role="alert" className="text-sm leading-relaxed text-[#6A4D36]">
            このリンクは使用済みか、有効期限が切れています。ログイン画面の「パスワードをお忘れですか？」から、もう一度メールを送ってください。
          </p>
        )}
        {status === 'invalid' && (
          <Link
            href="/login?mode=login"
            className="rounded-xl bg-[#7B63A8] px-4 py-3 text-center text-sm font-bold text-white hover:bg-[#6A5299] transition"
          >
            ログイン画面へ
          </Link>
        )}

        {status === 'ready' && (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <p className="break-all text-xs leading-relaxed text-[#6A4D36]">{email} の新しいパスワードを決めてください。</p>
            {/* パスワード管理アプリが、どのアカウントの変更か分かるように置く */}
            <input type="email" value={email} readOnly autoComplete="username" className="hidden" />
            <div>
              <label htmlFor="new-password" className="mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#6A4D36]">
                  <Lock className="h-3.5 w-3.5" />
                  新しいパスワード
                </span>
                <span className="text-[11px] font-medium text-[#8C6A4A]">8文字以上</span>
              </label>
              <input
                id="new-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={saving}
                autoComplete="new-password"
                className="w-full rounded-xl border border-[#8C6A4A]/20 bg-white/80 px-3 py-2.5 text-base font-medium text-[#2A2A2A] outline-none transition focus:border-[#7B63A8] focus:ring-2 focus:ring-[#7B63A8]/15 disabled:opacity-60"
              />
            </div>
            {error && (
              <div role="alert" className="flex items-center gap-2 rounded-xl border border-[#B5483C]/30 bg-[#F8D9C4] p-3 text-[#B5483C]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span className="text-xs font-bold">{error}</span>
              </div>
            )}
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#7B63A8] px-4 py-3.5 text-sm font-bold text-white shadow-[0_2px_0_#5f55b8] hover:bg-[#6A5299] transition disabled:opacity-60"
            >
              {saving ? '変更中...' : 'パスワードを変更する'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
