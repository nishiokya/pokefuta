import { NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@/lib/supabase/route-handler';
import { authUnavailableResponse, verifyUser } from '@/lib/supabase/verified-user';
import { loadLikeGallery } from '@/lib/load-like-gallery';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  const client = await createRouteHandlerClient();
  const { user, unavailable } = await verifyUser(client);
  if (unavailable) return authUnavailableResponse();
  if (!user) return NextResponse.json(null, { status: 401, headers });
  const view = new URL(request.url).searchParams.get('view');
  if (view !== 'received' && view !== 'sent') return NextResponse.json(null, { status: 400, headers });
  try {
    return NextResponse.json(await loadLikeGallery(client, { view, userId: user.id }), { headers });
  } catch (error) {
    console.error('Personal likes unavailable', error);
    return NextResponse.json(null, { status: 503, headers });
  }
}
