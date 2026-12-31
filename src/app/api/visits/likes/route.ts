import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createRouteHandlerClient } from '@/lib/supabase/route-handler';
import { MAX_VISIT_LIKES_PER_REQUEST, parseVisitIds } from '@/lib/visit-likes';
import { getVerifiedUser } from '@/lib/supabase/verified-user';

export const dynamic = 'force-dynamic';

// 未ログイン時だけ公開分の集計値をプロセス内で短時間再利用する。
// ログイン時は本人の状態を含め、毎回 RLS を通して取得する。
const counts = new Map<string, { count: number; until: number }>();

export async function GET(request: NextRequest) {
  const ids = parseVisitIds(request.nextUrl.searchParams.get('ids'));
  if (ids.length === 0) {
    return NextResponse.json(
      { success: false, likes: {}, error: 'ids is required' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  if (ids.length > MAX_VISIT_LIKES_PER_REQUEST) {
    return NextResponse.json(
      { success: false, likes: {}, error: `ids must be ${MAX_VISIT_LIKES_PER_REQUEST} or fewer` },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const supabase = await createRouteHandlerClient({ cookies });

    const viewer = await getVerifiedUser(supabase);
    const likes: Record<string, { likes: number; userLiked: boolean }> = {};
    const now = Date.now();
    // キャッシュがあっても現在の公開設定は毎回確認する。
    const cached = !viewer && ids.every(id => (counts.get(id)?.until ?? 0) > now);
    const query = supabase.from('visit');
    const { data, error } = viewer
      ? await query.select('id, totals:visit_like(count), mine:visit_like(id)')
          .in('id', ids).eq('mine.user_id', viewer.id)
      : await query.select(cached ? 'id' : 'id, totals:visit_like(count)')
          .in('id', ids).eq('is_public', true);
    if (error) throw error;
    type Row = { id: string; totals?: { count: number }[]; mine?: { id: string }[] };
    for (const row of (data ?? []) as unknown as Row[]) {
      const count = row.totals?.[0]?.count ?? counts.get(row.id)?.count ?? 0;
      likes[row.id] = { likes: count, userLiked: Boolean(row.mine?.length) };
      if (!viewer && !cached) {
        if (counts.size >= 2000) counts.delete(counts.keys().next().value!);
        counts.set(row.id, { count, until: now + 60_000 });
      }
    }

    return NextResponse.json(
      { success: true, likes },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    console.error('Failed to load visit likes:', error);
    return NextResponse.json(
      { success: false, likes: {}, error: 'Failed to load visit likes' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
