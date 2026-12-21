import { loadTrip } from '@/lib/public-trip';
import { storage } from '@/lib/storage';
import { feedKey } from '@/lib/trip-feed';
import { createRouteHandlerClient } from '@/lib/supabase/route-handler';
import { verifyUser, authUnavailableResponse } from '@/lib/supabase/verified-user';

export async function POST(request: Request, { params }: { params: { id: string } }) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return new Response(null, { status: 415 });
  const { user, unavailable } = await verifyUser(createRouteHandlerClient());
  if (unavailable) return authUnavailableResponse();
  if (!user) return new Response(null, { status: 401 });
  const body = await request.json().catch(() => null);
  if (typeof body?.listed !== 'boolean') return new Response(null, { status: 400 });
  try {
    const trip = await loadTrip(params.id);
    if (!trip || trip.photos.some(p => p.visit?.user_id !== user.id)) return new Response(null, { status: 403 });
    const key = feedKey(params.id);
    if (body.listed) {
      await storage.put(key, Buffer.from('{}'), { contentType: 'application/json', cacheControl: 'private, no-store', ifAbsent: true });
    } else {
      if (!storage.delete) throw new Error('Storage delete unavailable');
      await storage.delete(key);
    }
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
