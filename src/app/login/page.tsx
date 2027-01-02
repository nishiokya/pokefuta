'use client';

import { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import { MANHOLE_TOTAL_FALLBACK } from '@/lib/manhole-total';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, Camera, Lock, Mail, MapPin, Search, Sparkles, Stamp } from 'lucide-react';
import { createBrowserClient } from '@/lib/supabase/client';
import { useAnalytics } from '@/lib/hooks/useAnalytics';
import type { ManholeTitle } from '@/types/database';
import { pageTitle } from '@/lib/constants';
import { PhraseText } from '@/components/PhraseText';
import { DATA_SITE_PREFIX, getSafeRedirectPath, getSignupReturnPath } from '@/lib/auth-redirect';
import { getSignupErrorMessage } from '@/lib/signup-error-message';
import { getResetRequestErrorMessage } from '@/lib/password-reset';
import { createRecoveryClient } from '@/lib/supabase/recovery';

type RarePreviewManhole = {
  id: number;
  prefecture?: string | null;
  municipality?: string | null;
  city?: string | null;
  title?: string | null;
  pokemons?: string[] | null;
  titles?: ManholeTitle[] | null;
  hashtags?: string[] | null;
  title_tags?: string[] | null;
};

type RarePreviewItem = {
  id: number;
  badge: string;
  title: string;
  location: string;
  pokemon: string;
};

function getAuthErrorMessage(value: string | null) {
  if (value === 'missing_auth_code') return '確認リンクが無効です。メールのリンクをもう一度開いてください。';
  if (value === 'email_confirm_failed')
    return 'このブラウザではログインまで進めませんでしたが、メールアドレスの確認は済んでいます。登録したメールアドレスとパスワードでログインしてください。';
  if (value === 'email_link_invalid')
    return '確認リンクが使用済みか、有効期限が切れています。確認済みならそのままログインできます。ログインできないときは、新規登録タブから同じメールアドレスでもう一度登録すると確認メールが届き直します。';
  // Google・Apple 共通（コールバックからはどちらのログインか分からない）
  if (value === 'exchange_failed') return 'ログインに失敗しました。もう一度お試しください。';
  if (value === 'oauth_access_denied') return 'ログインがキャンセルされました。もう一度お試しください。';
  if (value === 'oauth_server_error') return 'ログインでエラーが発生しました。しばらくしてから再度お試しください。';
  return null;
}

function getLoginErrorMessage(message: string): string {
  const msg = message.toLowerCase();
  if (msg.includes('rate limit')) return 'ログイン試行回数が上限に達しました。しばらく待ってから再度お試しください。';
  if (msg.includes('invalid login credentials') || msg.includes('invalid email or password'))
    return 'メールアドレスまたはパスワードが正しくありません。';
  if (msg.includes('email not confirmed'))
    return 'メールアドレスの確認が完了していません。確認メールのリンクをクリックしてください。';
  return message || 'ログインに失敗しました';
}

const getSortedTitles = (titles?: ManholeTitle[] | null) =>
  [...(Array.isArray(titles) ? titles : [])].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

const getRareBadge = (title?: ManholeTitle) => {
  if (!title) return '称号つき';
  if (title.key === 'unique_pokemon') return '激レア';
  if (title.key === 'rare_pokemon') return 'レア';
  if (['north_end', 'south_end', 'east_end', 'west_end'].includes(title.key)) return '端っこ';
  if (title.key === 'newest') return '新作';
  return '発見候補';
};

const getLocationLabel = (manhole: RarePreviewManhole) =>
  [manhole.prefecture, manhole.city || manhole.municipality].filter(Boolean).join(' ') || '場所未設定';

const getRarePreviewItems = (manholes: RarePreviewManhole[]): RarePreviewItem[] =>
  manholes
    .map((manhole) => {
      const topTitle = getSortedTitles(manhole.titles)[0];
      if (!topTitle) return null;
      return {
        id: manhole.id,
        badge: getRareBadge(topTitle),
        title: topTitle.label,
        location: getLocationLabel(manhole),
        pokemon:
          Array.isArray(manhole.pokemons) && manhole.pokemons.length > 0
            ? manhole.pokemons.slice(0, 2).join('・')
            : manhole.title || 'ポケふた',
      };
    })
    .filter((item): item is RarePreviewItem => item !== null)
    .slice(0, 3);

function RareFomoBox({ items }: { items: RarePreviewItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="relative rounded-2xl border border-[#DDA63A]/30 bg-[#FFF0C7]/90 p-4 flex flex-col gap-3">
      <span className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white border border-[#8C6A4A]/20 flex items-center justify-center shadow-sm">
        <Sparkles className="w-3.5 h-3.5 text-[#B5483C]" />
      </span>
      <div className="pr-10">
        <p className="text-xs font-extrabold text-[#8C6315]">未発見のレアふたが待っています</p>
        <p className="mt-1 text-[11px] font-medium leading-relaxed text-[#6A4D36]">
          <PhraseText text="登録すると訪問済みと照らし合わせて、称号つきの候補を探せます。" />
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        {items.map((item) => (
          <Link
            key={item.id}
            href={`/manhole/${item.id}`}
            className="flex items-center gap-2.5 rounded-xl border border-[#8C6A4A]/15 bg-white/80 px-3 py-2 hover:bg-white transition"
          >
            <span className="shrink-0 rounded-full bg-[#B5483C]/10 px-2 py-0.5 text-[10px] font-extrabold text-[#B5483C] whitespace-nowrap">
              {item.badge}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-extrabold text-[#4F3828]">{item.title}</span>
              <span className="mt-0.5 block truncate text-[11px] font-medium text-[#6A4D36]">
                {item.location} / {item.pokemon}
              </span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function ValueRow({
  icon: Icon,
  title,
  desc,
}: {
  icon: React.FC<{ className?: string }>;
  title: string;
  desc: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-10 h-10 rounded-xl bg-[#7B63A8]/10 flex items-center justify-center shrink-0">
        <Icon className="w-5 h-5 text-[#7B63A8]" />
      </span>
      <div className="min-w-0">
        <p className="font-extrabold text-sm text-[#2A2A2A]">{title}</p>
        <p className="text-xs font-medium text-[#6A4D36] leading-relaxed mt-0.5">{desc}</p>
      </div>
    </div>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = getSafeRedirectPath(searchParams.get('redirect'));
  const hasRedirect = redirectTo !== '/';
  const fromRegister = searchParams.get('from') === 'register';
  const fromPasswordReset = searchParams.get('from') === 'password_reset';
  const fromEmailConfirmed = searchParams.get('from') === 'email_confirmed';
  // Google・Apple とも from=google_oauth で戻る（値はデプロイ中の人のために据え置き）
  const fromOAuth = searchParams.get('from') === 'google_oauth';
  const fromDataSite = searchParams.get('from') === 'data' || redirectTo.startsWith(DATA_SITE_PREFIX);
  const conversion = searchParams.get('conversion');
  const authError = searchParams.get('auth_error');

  // 明示指定が最優先。ヘッダーの[ログイン]/[新規登録]はどちらも /login へ来るので、
  // これが無いと「ラベルと開くタブが食い違う」（写真館では両方が新規登録タブ、
  // 図鑑からは from=data のせいで両方がログインタブになっていた）
  const modeParam = searchParams.get('mode');
  const [mode, setMode] = useState<'signup' | 'login'>(
    modeParam === 'signup' || modeParam === 'login'
      ? modeParam
      : hasRedirect || fromDataSite
        ? 'login'
        : 'signup',
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [rarePreviewItems, setRarePreviewItems] = useState<RarePreviewItem[]>([]);

  const supabase = useMemo(() => createBrowserClient(), []);
  const {
    trackLoginStart,
    trackLoginSuccess,
    trackSignupStart,
    trackSignupComplete,
    trackSignupEmailConfirmed,
    setUser,
    trackAuthError,
    updateUserProperties,
  } = useAnalytics();

  useEffect(() => {
    document.title = pageTitle('ログイン / 新規登録');
  }, []);

  // 見出しの「N か所のポケふた」は DB の枚数を使う（書き込みの数字は古くなる）
  const [manholeTotal, setManholeTotal] = useState(MANHOLE_TOTAL_FALLBACK);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/site-stats', { credentials: 'omit' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const n = data?.manholes;
        if (!cancelled && typeof n === 'number' && n > 0) setManholeTotal(n);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const authErrorMessage = getAuthErrorMessage(authError);
    if (!authError || !authErrorMessage) return;
    setError(authErrorMessage);
    trackAuthError(authError, authErrorMessage);
  }, [authError, trackAuthError]);

  // data.pokefuta.com へ戻る場合はフルページ遷移（Next のルーターは外部 URL を扱えない）
  const navigateAfterAuth = useCallback(
    (target: string) => {
      if (target.startsWith(DATA_SITE_PREFIX)) {
        window.location.assign(target);
        return;
      }
      router.replace(target);
      router.refresh();
    },
    [router],
  );

  useEffect(() => {
    if (!fromEmailConfirmed || conversion !== 'signup_email_confirmed') return;
    let isMounted = true;
    const complete = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!isMounted || !session?.user?.id) return;
      const storageKey = `pokefuta:signup_email_confirmed:${session.user.id}`;
      if (sessionStorage.getItem(storageKey) !== 'true') {
        setUser(session.user.id);
        trackSignupEmailConfirmed({
          conversion_type: 'signup_email_confirmed',
          redirect_target: redirectTo,
          auth_flow: 'email_confirmation',
        });
        updateUserProperties({ registered_user: true });
        sessionStorage.setItem(storageKey, 'true');
      }
      navigateAfterAuth(redirectTo);
    };
    complete().catch((err) => console.error('メール確認後のログイン状態確認に失敗:', err));
    return () => {
      isMounted = false;
    };
  }, [conversion, fromEmailConfirmed, navigateAfterAuth, redirectTo, setUser, supabase, trackSignupEmailConfirmed, updateUserProperties]);

  useEffect(() => {
    if (!fromOAuth) return;
    let isMounted = true;
    const complete = async () => {
      let session = null;

      // The route handler passes the raw OAuth code in the URL so we can exchange
      // it client-side. This avoids Next.js 14 App Router's unreliable Set-Cookie
      // propagation through NextResponse.redirect() in server Route Handlers.
      const oauthCode = searchParams.get('code');
      if (oauthCode) {
        const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(oauthCode);
        if (exchangeError) {
          // Code may have already been used (e.g. page refresh). Check if already logged in.
          const { data: existing } = await supabase.auth.getSession();
          if (existing.session?.user?.id) {
            session = existing.session;
          } else {
            if (isMounted) setError('ログインに失敗しました。もう一度お試しください。');
            return;
          }
        } else {
          session = data.session;
        }
      } else {
        // Fallback: server-side exchange already set the session (older path)
        const { data } = await supabase.auth.getSession();
        session = data.session;
      }

      if (!isMounted || !session?.user?.id) return;

      // Read intent stored before OAuth redirect; fall back to safe defaults
      let oauthNext = '/';
      let oauthMode = 'login';
      try {
        const stored = sessionStorage.getItem('pokefuta:oauth_intent');
        if (stored) {
          const parsed = JSON.parse(stored);
          oauthNext = getSafeRedirectPath(parsed.next) || '/';
          oauthMode = parsed.mode || 'login';
        }
      } catch {}
      sessionStorage.removeItem('pokefuta:oauth_intent');

      // Analytics fire once per login (idempotent via storageKey)
      const storageKey = `pokefuta:google_oauth:${session.user.id}`;
      if (sessionStorage.getItem(storageKey) !== 'true') {
        setUser(session.user.id);
        if (oauthMode === 'signup') {
          trackSignupComplete();
        } else {
          trackLoginSuccess();
        }
        updateUserProperties({ registered_user: true });
        sessionStorage.setItem(storageKey, 'true');
      }

      // Always redirect to destination regardless of whether analytics fired
      navigateAfterAuth(oauthNext);
    };
    complete().catch((err) => console.error('OAuth後のログイン状態確認に失敗:', err));
    return () => {
      isMounted = false;
    };
  }, [fromOAuth, navigateAfterAuth, searchParams, setError, setUser, supabase, trackLoginSuccess, trackSignupComplete, updateUserProperties]);

  useEffect(() => {
    let isMounted = true;
    const load = async () => {
      try {
        const response = await fetch('/api/manholes/rare-preview');
        const data = await response.json();
        if (!response.ok || data?.success === false)
          throw new Error(data?.details || data?.error || 'Failed');
        const manholes: RarePreviewManhole[] = Array.isArray(data?.manholes) ? data.manholes : [];
        const items = getRarePreviewItems(
          manholes.filter((m) => Array.isArray(m.titles) && m.titles.length > 0),
        );
        if (isMounted) setRarePreviewItems(items);
      } catch (err) {
        console.warn('レアポケふた候補の取得に失敗:', err);
      }
    };
    load();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setResetNotice(null);
    trackLoginStart();
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) {
        trackAuthError(signInError.code || signInError.name || 'login_error', signInError.message);
        throw signInError;
      }
      if (data.session) {
        if (data.user?.id) setUser(data.user.id);
        trackLoginSuccess();
        updateUserProperties({ registered_user: true });
        navigateAfterAuth(redirectTo);
      } else {
        setError('ログインに失敗しました。セッションが作成されませんでした。');
      }
    } catch (err: any) {
      setError(getLoginErrorMessage(err?.message ?? ''));
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    trackSignupStart();
    try {
      if (password.length < 8) throw new Error('パスワードは8文字以上で入力してください');
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://pokefuta.com';
      const callbackUrl = new URL('/auth/callback', origin);
      const returnPath = getSignupReturnPath(redirectTo);
      callbackUrl.searchParams.set('next', returnPath);
      callbackUrl.searchParams.set('conversion', 'signup_email_confirmed');
      const { data, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: callbackUrl.toString(),
          data: {},
        },
      });
      if (signUpError) throw signUpError;
      if (data.user) {
        setUser(data.user.id);
        trackSignupComplete();
        router.push(`/login?from=register&redirect=${encodeURIComponent(returnPath)}`);
      }
    } catch (err: any) {
      // name は AuthApiError で区別がつかないので code（over_email_send_rate_limit など）を先に送る
      trackAuthError(err.code || err.name || 'signup_error', err.message);
      setError(getSignupErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setResetNotice(null);
    const address = email.trim();
    if (!address) {
      setError('登録したメールアドレスを入力してから、もう一度「パスワードをお忘れですか？」を押してください。');
      return;
    }
    setLoading(true);
    try {
      const { error: resetError } = await createRecoveryClient().auth.resetPasswordForEmail(address, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (resetError) throw resetError;
      // 登録の有無は Supabase が返さない（第三者に登録の有無を知らせないため）ので、言い切らない
      setResetNotice(
        `${address} が登録されていれば、再設定メールが届きます。メールのリンクから新しいパスワードを決めてください。届かないときは迷惑メールもご確認ください。GoogleかAppleで登録した方は、上のボタンからログインできます。`,
      );
    } catch (err: any) {
      trackAuthError(err?.code || err?.name || 'password_reset_request_error');
      setError(getResetRequestErrorMessage(err ?? {}));
    } finally {
      setLoading(false);
    }
  };

  const handleOAuth = async (provider: 'google' | 'apple') => {
    setLoading(true);
    setError(null);
    if (mode === 'signup') trackSignupStart();
    else trackLoginStart();
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://pokefuta.com';
      // Store intent in sessionStorage so the login page can read it after callback.
      sessionStorage.setItem('pokefuta:oauth_intent', JSON.stringify({ next: redirectTo, mode }));
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${origin}/auth/callback` },
      });
      if (oauthError) throw oauthError;
    } catch (err: any) {
      trackAuthError(err.name || `${provider}_oauth_error`, err.message);
      setError(err.message || 'ログインに失敗しました');
      setLoading(false);
    }
  };

  const switchMode = (next: 'signup' | 'login') => {
    setMode(next);
    setError(null);
    setResetNotice(null);
  };

  const renderAuthContent = () => (
    <div className="flex flex-col gap-4">
      {/* Tab toggle */}
      <div className="grid grid-cols-2 rounded-xl bg-[#F6EEDC] p-1 text-sm font-bold">
        <button
          type="button"
          onClick={() => switchMode('signup')}
          className={`rounded-lg py-2 transition ${
            mode === 'signup' ? 'bg-white text-[#7B63A8] shadow-sm' : 'text-[#8C6A4A] hover:text-[#7B63A8]'
          }`}
        >
          新規登録
        </button>
        <button
          type="button"
          onClick={() => switchMode('login')}
          className={`rounded-lg py-2 transition ${
            mode === 'login' ? 'bg-white text-[#7B63A8] shadow-sm' : 'text-[#8C6A4A] hover:text-[#7B63A8]'
          }`}
        >
          ログイン
        </button>
      </div>

      {/* Google と Apple は横に2つ並べる。幅 320px の画面でも収まるよう、見える文字はサービス名だけにし、
          「Googleでログイン」「Appleでサインイン」などの全文は aria-label に残す */}
      <div className="grid grid-cols-2 gap-2">
        {/* Google OAuth */}
        <button
          type="button"
          onClick={() => handleOAuth('google')}
          disabled={loading}
          className="flex items-center justify-center gap-2 w-full whitespace-nowrap rounded-xl border border-[#8C6A4A]/20 bg-white px-2 py-3 text-sm font-bold text-[#2A2A2A] shadow-sm hover:bg-gray-50 transition disabled:opacity-60"
          aria-label={mode === 'signup' ? 'Googleではじめる' : 'Googleでログイン'}
        >
          <span className="w-5 h-5 rounded-full border-2 border-[#8C6A4A]/30 flex items-center justify-center text-[10px] font-extrabold leading-none select-none">
            G
          </span>
          Google
        </button>

        {/* Apple OAuth。見た目と文言は Apple のガイドライン（黒地・白ロゴ・「Appleでサインイン」「Appleで登録」）に合わせる */}
        <button
          type="button"
          onClick={() => handleOAuth('apple')}
          disabled={loading}
          className="flex items-center justify-center gap-2 w-full whitespace-nowrap rounded-xl bg-black px-2 py-3 text-sm font-bold text-white shadow-sm hover:bg-[#1f1f1f] transition disabled:opacity-60"
          aria-label={mode === 'signup' ? 'Appleで登録' : 'Appleでサインイン'}
        >
          <svg viewBox="0 0 17 20" className="w-4 h-5 fill-current" aria-hidden="true">
            <path d="M14.06 10.63c-.02-2.2 1.8-3.26 1.88-3.31-1.02-1.5-2.62-1.7-3.19-1.72-1.36-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.11 8.79.73 1.06 1.6 2.25 2.75 2.2 1.1-.04 1.52-.71 2.85-.71 1.33 0 1.71.71 2.88.69 1.19-.02 1.94-1.08 2.67-2.14.84-1.23 1.19-2.42 1.21-2.48-.03-.01-2.31-.89-2.33-3.55zM11.88 4.16c.61-.74 1.02-1.76.91-2.78-.88.04-1.94.59-2.57 1.32-.56.65-1.06 1.69-.93 2.69.98.08 1.98-.5 2.59-1.23z" />
          </svg>
          Apple
        </button>
      </div>

      {/* OR divider */}
      <div className="flex items-center gap-3 text-[#8C6A4A]/70 text-xs" role="separator">
        <span className="flex-1 h-px bg-[#8C6A4A]/20" />
        または
        <span className="flex-1 h-px bg-[#8C6A4A]/20" />
      </div>

      {/* Error */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#B5483C]/30 bg-[#F8D9C4] p-3 flex items-center gap-2 text-[#B5483C]"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="text-xs font-bold">{error}</span>
        </div>
      )}

      {resetNotice && (
        <p role="status" className="break-words rounded-xl border border-[#7B63A8]/20 bg-white/70 p-3 text-xs font-bold leading-relaxed text-[#4F3828]">
          {resetNotice}
        </p>
      )}

      {/* Form */}
      <form onSubmit={mode === 'signup' ? handleSignup : handleLogin} className="flex flex-col gap-3">
        <div>
          <label className="flex items-center gap-1.5 mb-1.5 text-xs font-bold text-[#6A4D36]">
            <Mail className="w-3.5 h-3.5" />
            メールアドレス
          </label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="your@email.com"
            required
            disabled={loading}
            autoComplete="email"
            className="w-full rounded-xl border border-[#8C6A4A]/20 bg-white/80 px-3 py-2.5 text-sm font-medium text-[#2A2A2A] outline-none transition focus:border-[#7B63A8] focus:ring-2 focus:ring-[#7B63A8]/15 disabled:opacity-60"
          />
        </div>
        <div>
          <label className="flex items-center justify-between mb-1.5">
            <span className="flex items-center gap-1.5 text-xs font-bold text-[#6A4D36]">
              <Lock className="w-3.5 h-3.5" />
              パスワード
            </span>
            {mode === 'signup' && (
              <span className="text-[11px] font-medium text-[#8C6A4A]">8文字以上</span>
            )}
          </label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            required
            disabled={loading}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            className="w-full rounded-xl border border-[#8C6A4A]/20 bg-white/80 px-3 py-2.5 text-sm font-medium text-[#2A2A2A] outline-none transition focus:border-[#7B63A8] focus:ring-2 focus:ring-[#7B63A8]/15 disabled:opacity-60"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="flex items-center justify-center gap-2 w-full rounded-xl bg-[#7B63A8] px-4 py-3.5 text-sm font-bold text-white shadow-[0_2px_0_#5f55b8] hover:bg-[#6A5299] transition disabled:opacity-60"
        >
          {mode === 'signup' ? (
            <>
              <Stamp className="w-4 h-4" />
              {loading ? '登録中...' : '無料でスタンプ帳をはじめる'}
            </>
          ) : (
            <>{loading ? 'ログイン中...' : 'ログインして続ける'}</>
          )}
        </button>
      </form>

      {/* Footer note */}
      {mode === 'signup' ? (
        <p className="text-[11px] text-[#8C6A4A] leading-relaxed text-center">
          登録すると{' '}
          <Link href="/terms" className="text-[#7B63A8] font-bold underline-offset-2 hover:underline">
            利用規約
          </Link>{' '}
          と{' '}
          <Link href="/privacy" className="text-[#7B63A8] font-bold underline-offset-2 hover:underline">
            プライバシーポリシー
          </Link>{' '}
          に同意したものとみなします。
        </p>
      ) : (
        <button
          type="button"
          onClick={handleForgotPassword}
          disabled={loading}
          className="flex items-center justify-center gap-1 py-2 text-xs font-bold text-[#7B63A8] mx-auto hover:opacity-70 transition"
        >
          パスワードをお忘れですか？
        </button>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F6EEDC] flex flex-col">
      {/* Auth header */}
      <header className="shrink-0 bg-[#FFF8EB] border-b border-[#8C6A4A]/20 px-4 py-3 flex items-center gap-2">
        <span className="font-extrabold text-[#7B63A8] text-base leading-tight">ポケふた写真館</span>
        <span className="flex-1" />
        <Link
          href="/nearby"
          className="flex items-center gap-1 text-xs font-bold text-[#8C6A4A] hover:text-[#7B63A8] transition"
        >
          <Search className="w-3.5 h-3.5" />
          探すへ
        </Link>
      </header>

      {/* Notification banners */}
      {(fromRegister || fromEmailConfirmed) && (
        <div className="px-4 pt-4 lg:px-6">
          <div className="max-w-5xl mx-auto rounded-xl border border-[#FFB347]/50 bg-[#FFF0C7] p-3 flex items-start gap-2">
            <Mail className="w-4 h-4 shrink-0 mt-0.5 text-[#9B5C2E]" />
            <div>
              <p className="text-xs font-extrabold text-[#4F3828]">登録完了！</p>
              <p className="mt-1 text-[11px] font-medium leading-relaxed text-[#6A4D36]">
                登録したメールアドレスに確認メールが送信されました。メール内のリンクをクリックして確認を完了してください。
              </p>
            </div>
          </div>
        </div>
      )}
      {fromPasswordReset && (
        <div className="px-4 pt-4 lg:px-6">
          <p role="status" className="max-w-5xl mx-auto rounded-xl border border-[#FFB347]/50 bg-[#FFF0C7] p-3 text-xs font-bold leading-relaxed text-[#4F3828]">
            パスワードを変更しました。新しいパスワードでログインしてください。
          </p>
        </div>
      )}
      {fromDataSite && (
        <div className="px-4 pt-4 lg:px-6">
          <div className="max-w-5xl mx-auto rounded-xl border border-[#7B63A8]/20 bg-white/70 p-3 flex items-start gap-2">
            <MapPin className="w-4 h-4 shrink-0 mt-0.5 text-[#7B63A8]" />
            <div>
              <p className="text-xs font-extrabold text-[#4F3828]">
                ポケふたデータベース（data.pokefuta.com）から来た方へ
              </p>
              <p className="mt-1 text-[11px] font-medium leading-relaxed text-[#6A4D36]">
                データベースと訪問記録アプリ（pokefuta.com）は共通アカウントです。
                ここでログインすると両方のサイトでログイン状態になり、ログイン後は元のページに自動で戻ります。
              </p>
            </div>
          </div>
        </div>
      )}
      {hasRedirect && !fromRegister && !fromDataSite && (
        <div className="px-4 pt-4 lg:px-6">
          <div className="max-w-5xl mx-auto rounded-xl border border-[#7B63A8]/20 bg-white/70 p-3">
            <p className="text-xs font-bold leading-relaxed text-[#7B63A8]">
              ログイン後、指定されたページに移動します。
            </p>
          </div>
        </div>
      )}

      {/* SP layout */}
      <main className="lg:hidden flex-1 p-4 flex flex-col gap-4 pb-10">
        {/* Hero card */}
        <div className="rounded-2xl border border-[#8C6A4A]/20 bg-[#FFF7E5] p-4 flex flex-col gap-2.5">
          <span className="inline-flex items-center gap-1.5 self-start bg-[#FFB347]/25 text-[#7B63A8] font-extrabold text-xs px-3 py-1 rounded-full">
            <Sparkles className="w-3 h-3" />
            ポケふたスタンプ帳
          </span>
          <h1 className="font-extrabold text-xl leading-snug text-[#2A2A2A]">
            {manholeTotal}か所のポケふたを、
            <br />
            あなただけのスタンプ帳に。
          </h1>
          <p className="text-xs font-medium leading-relaxed text-[#6A4D36]">
            <PhraseText text="旅先のポケふたを写真で記録。次に巡る一枚も、ここから。" />
          </p>
        </div>

        {/* Auth card */}
        <div className="rounded-2xl border border-[#8C6A4A]/20 bg-[#FFF7E5] p-4">
          {renderAuthContent()}
        </div>

        {/* Feature chips */}
        <div className="grid grid-cols-3 gap-2" aria-label="できること">
          {(
            [
              { icon: MapPin, label: '記録' },
              { icon: Camera, label: '写真' },
              { icon: Stamp, label: '達成率' },
            ] as const
          ).map(({ icon: Icon, label }) => (
            <div
              key={label}
              className="rounded-xl border border-[#8C6A4A]/20 bg-[#FFF7E5] px-2 py-3 flex flex-col items-center gap-1.5"
            >
              <Icon className="w-5 h-5 text-[#7B63A8]" />
              <span className="text-xs font-bold text-[#4F3828]">{label}</span>
            </div>
          ))}
        </div>

        <RareFomoBox items={rarePreviewItems} />
      </main>

      {/* PC layout */}
      <main className="hidden lg:flex flex-1 items-start p-6">
        <div
          className="w-full max-w-5xl mx-auto rounded-3xl overflow-hidden border border-[#8C6A4A]/20 shadow-xl bg-[#FFF7E5] grid"
          style={{ gridTemplateColumns: '1.06fr 0.94fr', minHeight: 560 }}
        >
          {/* Left: Value panel */}
          <div className="p-10 flex flex-col gap-5">
            <span className="inline-flex items-center gap-1.5 self-start bg-[#FFB347]/25 text-[#7B63A8] font-extrabold text-xs px-3 py-1 rounded-full">
              <Sparkles className="w-3 h-3" />
              ポケふたスタンプ帳
            </span>
            {/*
              33px だと2行目「あなただけのスタンプ帳に。」が 418px 必要で、
              左カラム 404px に入らず「に。」だけが3行目に落ちていた。
              30px なら 380px で収まる。
            */}
            <h1 className="font-extrabold text-[30px] leading-tight tracking-tight text-[#2A2A2A]">
              {manholeTotal}か所のポケふたを、
              <br />
              あなただけのスタンプ帳に。
            </h1>
            <p className="text-sm font-medium leading-relaxed text-[#6A4D36]">
              <PhraseText text="旅先で見つけたポケふたを写真で記録。訪問済みの場所も、次に巡る一枚も、ここから。" />
            </p>
            <div className="flex flex-col gap-4 mt-1">
              <ValueRow icon={MapPin} title="行った場所を記録" desc="訪問したポケふたが地図とリストに残る" />
              <ValueRow icon={Camera} title="写真で思い出を保存" desc="撮った一枚がそのまま図鑑のスタンプに" />
              <ValueRow icon={Stamp} title="都道府県の達成率" desc={`47都道府県・${manholeTotal}枚の収集状況がひと目で`} />
            </div>
            <div className="mt-auto pt-4">
              <RareFomoBox items={rarePreviewItems} />
            </div>
          </div>

          {/* Right: Auth form */}
          <div className="border-l border-[#8C6A4A]/20 bg-[#FFF8EB]/70 p-10 flex flex-col justify-center">
            <div className="flex flex-col gap-1 mb-6">
              <h2 className="font-extrabold text-xl text-[#2A2A2A]">
                {mode === 'signup' ? '無料ではじめる' : 'ログインして続ける'}
              </h2>
              <p className="text-sm text-[#6A4D36]">
                <PhraseText
                  text={
                    mode === 'signup'
                      ? '30秒でスタンプ帳ができます。すでにお持ちの方はログインへ。'
                      : 'スタンプ帳の続きに戻れます。'
                  }
                />
              </p>
            </div>
            {renderAuthContent()}
          </div>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6EEDC] flex items-center justify-center">
          <div className="font-pixelJp text-[#7B63A8]">
            読み込み中<span className="rpg-loading" />
          </div>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
