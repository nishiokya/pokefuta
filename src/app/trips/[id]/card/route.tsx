import { loadTrip } from '@/lib/public-trip';
import { renderTripCard } from './render';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const trip = await loadTrip(params.id);
  if (!trip) return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  return renderTripCard(trip, new URL(request.url).searchParams.get('format') === 'portrait');
}
