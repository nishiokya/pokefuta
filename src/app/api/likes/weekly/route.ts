import { NextResponse } from 'next/server';
import { createAnonClient } from '@/lib/supabase/anon';
import { loadLikeGallery } from '@/lib/load-like-gallery';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const gallery = await loadLikeGallery(createAnonClient(), { view: 'weekly' });
    return NextResponse.json(gallery, {
      headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300' },
    });
  } catch (error) {
    console.error('Weekly likes unavailable', error);
    return NextResponse.json(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
