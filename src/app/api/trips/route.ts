import { renderTripCard } from '@/app/trips/[id]/card/render';
import { tripManifestId } from '@/lib/trip-manifest';
import { NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@/lib/supabase/route-handler';
import { verifyUser, authUnavailableResponse } from '@/lib/supabase/verified-user';
import { storage } from '@/lib/storage';
import { selection } from '@/lib/trip-card';
import { resolveTrip, tripKey } from '@/lib/public-trip';

export async function POST(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return new Response(null, { status: 415 });
  }
  const { user, unavailable } = await verifyUser(await createRouteHandlerClient());
  if (unavailable) return authUnavailableResponse();
  if (!user) return new Response(null, { status: 401 });
  const input = selection(await request.json().catch(() => null));
  if (!input) return new Response(null, { status: 400 });
  const trip = await resolveTrip(input, user.id);
  if (!trip) return new Response(null, { status: 403 });
  if (new URL(request.url).searchParams.get('preview') === '1') {
    return renderTripCard(trip, input.format === 'portrait');
  }
  // 写真IDと表示設定のみを保存。位置・ユーザーID・画像は複製しない。
  const id = tripManifestId(user.id, input);
  const result = { id, title: trip.title, stats: trip.stats, caption: trip.caption };
  if (await storage.exists?.(tripKey(id))) return NextResponse.json(result);
  await storage.put(tripKey(id), Buffer.from(JSON.stringify(input)), {
    contentType: 'application/json', cacheControl: 'private, no-store',
  });
  return NextResponse.json(result, { status: 201 });
}
