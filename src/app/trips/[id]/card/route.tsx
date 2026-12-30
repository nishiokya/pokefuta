import { loadTrip } from '@/lib/public-trip';
import { renderTripCard } from './render';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  let trip;
  try {
    trip = await loadTrip(params.id);
  } catch {
    console.error('[trip-card] load failed');
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (!trip) return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  const image = await renderTripCard(trip, new URL(request.url).searchParams.get('format') === 'portrait');
  // 匿名 GET の成功時だけ。編集プレビューとエラーは private, no-store のまま。
  if (image.ok) image.headers.set('Cache-Control', 'public, max-age=0, s-maxage=300, must-revalidate');
  return image;
}
