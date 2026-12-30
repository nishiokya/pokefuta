import { NextResponse } from 'next/server';
import { createAnonClient } from '@/lib/supabase/anon';
import { likeMonths, rankPhotos } from '@/lib/like-gallery';
import { loadReactions } from '@/lib/load-like-gallery';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { last, current, next } = likeMonths(new Date());
    const rows = await loadReactions(createAnonClient(), { view: 'monthly', start: last, end: next });
    const boundary = Date.parse(current);
    return NextResponse.json({
      this: rankPhotos(rows.filter(row => Date.parse(row.created_at) >= boundary)),
      last: rankPhotos(rows.filter(row => Date.parse(row.created_at) < boundary)),
    }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=3600' } });
  } catch (error) {
    console.error('Monthly likes unavailable', error);
    return NextResponse.json(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
