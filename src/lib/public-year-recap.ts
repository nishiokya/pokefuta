import 'server-only';
import { cache } from 'react';
import { createHash } from 'node:crypto';
import { getPublicLiveClient, FALLBACK_DISPLAY_NAME, type PublicProfileRow } from '@/lib/user-prefecture-progress';
import { recapYearRange, RECAP_YEAR, summarizeRecapVisits, type RecapVisit } from '@/lib/year-recap';

export const loadPublicYearRecap = cache(async (userId: string) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) return null;
  const client = getPublicLiveClient();
  if (!client) throw new Error('Supabase client is not configured');
  const { data: profile, error: profileError } = await client.rpc(
    'get_public_profile' as never,
    { p_user_id: userId } as never,
  );
  if (profileError) throw new Error(profileError.message);
  const user = (profile as PublicProfileRow[] | null)?.[0];
  if (!user) return null;

  const { start, end } = recapYearRange(RECAP_YEAR);
  const visits: RecapVisit[] = [];
  // 写真を含まない公開ビューから年内の全訪問を読み、再訪した蓋は1枚と数える。
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from('public_user_visit_base')
      .select('manhole_id, manhole_prefecture, manhole_pokemons')
      .eq('public_user_id', userId)
      .gte('shot_at', start)
      .lt('shot_at', end)
      .order('id')
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(error.message);
    visits.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  const stats = summarizeRecapVisits(visits);
  const { data: photos, error: photoError } = await client.from('public_user_visit_card')
    .select('manhole_id, latest_photo_id')
    .eq('public_user_id', userId)
    .gte('shot_at', start)
    .lt('shot_at', end)
    .not('latest_photo_id', 'is', null)
    .order('shot_at', { ascending: false })
    .order('id')
    .limit(12);
  if (photoError) console.warn('Year recap photos unavailable:', photoError.message);

  const photoIds: string[] = [];
  const seen = new Set<number>();
  for (const photo of photos ?? []) {
    if (photo.manhole_id === null || !photo.latest_photo_id || seen.has(photo.manhole_id)) continue;
    seen.add(photo.manhole_id);
    photoIds.push(photo.latest_photo_id);
    if (photoIds.length === 3) break;
  }

  const displayName = user.display_name || FALLBACK_DISPLAY_NAME;
  const version = createHash('sha256')
    .update(JSON.stringify([displayName, stats, photoIds]))
    .digest('hex').slice(0, 16);
  return { userId, displayName, ...stats, photoIds, version };
});

export type PublicYearRecap = NonNullable<Awaited<ReturnType<typeof loadPublicYearRecap>>>;
