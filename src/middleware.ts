import { createServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { authCookieOptions } from '@/lib/supabase/cookies';
import { DESIGN_MANHOLE_SUBMISSION_SUSPENDED } from '@/lib/design-manhole-submission-status';

// ミドルウェアはトークン更新のついでに Set-Cookie を書く。その応答が共有キャッシュに
// 載ると、同じ URL を開いた別人にログイン状態が渡る（2026-11-01、投稿が別人名義で保存された）。
// ここを通る応答は必ず private, no-store にする。ページ側も force-dynamic にしてある
// （src/app/upload/layout.tsx・src/app/design-manholes/new/layout.tsx）。
const NO_SHARED_CACHE = 'private, no-store';

function noSharedCache<T extends NextResponse>(res: T): T {
  res.headers.set('Cache-Control', NO_SHARED_CACHE);
  return res;
}

export async function middleware(req: NextRequest) {
  const res = noSharedCache(NextResponse.next());

  // Supabase環境変数が設定されていない場合は認証チェックをスキップ
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return res;
  }

  try {
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      {
        cookieOptions: authCookieOptions,
        cookies: {
          getAll() {
            return req.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) =>
              res.cookies.set(name, value, options)
            );
          },
        },
      }
    );

    // セッション更新
    const {
      data: { session },
    } = await supabase.auth.getSession();

    // 認証が必要なページへのアクセス
    // upload ページは認証必須
    // visits ページはプレビューモードがあるため未認証でもアクセス可能
    // デザインマンホール投稿が停止中は、ログインを求める前に停止案内を見せる
    // （ログインさせた先が「投稿できません」では意味がない）
    const protectedPaths = DESIGN_MANHOLE_SUBMISSION_SUSPENDED
      ? ['/upload']
      : ['/upload', '/design-manholes/new'];
    const isProtectedPath = protectedPaths.some(path => req.nextUrl.pathname.startsWith(path));

    if (!session && isProtectedPath) {
      const redirectUrl = new URL('/login', req.url);
      // クエリ（?manhole_id= 等）も保持してログイン後に復元する
      redirectUrl.searchParams.set('redirect', req.nextUrl.pathname + req.nextUrl.search);
      // data.pokefuta.com からの導線では /login に文脈を引き継ぐ（fromDataSite 案内表示）
      if (req.nextUrl.searchParams.get('from') === 'data') {
        redirectUrl.searchParams.set('from', 'data');
      }
      return noSharedCache(NextResponse.redirect(redirectUrl));
    }

    return res;
  } catch (error) {
    console.error('Middleware error:', error);
    return res;
  }
}

export const config = {
  matcher: ['/upload/:path*', '/design-manholes/new/:path*'],
};
