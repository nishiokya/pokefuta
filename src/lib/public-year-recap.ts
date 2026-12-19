import 'server-only';
import { tripRange } from './trip-day';
import { safeSocialUrl, X_HOSTS } from './social-url';
import { cache } from 'react';
import { createHash } from 'node:crypto';
import { getPublicLiveClient, FALLBACK_DISPLAY_NAME, type PublicProfileRow } from '@/lib/user-prefecture-progress';
import { recapYearRange, RECAP_YEAR, summarizeRecapVisits, selectRecapPhotos, type RecapVisit } from '@/lib/year-recap';

export const loadPublicYearRecap = cache(async (userId: string, day?: string) => {
  const range = day === undefined ? recapYearRange(RECAP_YEAR) : tripRange(day);
  if (!range) return null;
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

  const { start, end } = range;
  const visits: (RecapVisit & { latest_photo_id: string | null })[] = [];
  // 撮影順に公開訪問と代表写真IDを一括取得し、集計と写真選定で共有する。
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from('public_user_visit_card')
      .select('manhole_id, manhole_prefecture, manhole_pokemons, latest_photo_id')
      .eq('public_user_id', userId)
      .gte('shot_at', start)
      .lt('shot_at', end)
      .order('shot_at')
      .order('id')
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(error.message);
    visits.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  const stats = summarizeRecapVisits(visits);
  const photoIds = selectRecapPhotos(visits);

  const displayName = user.display_name || FALLBACK_DISPLAY_NAME;
  const version = createHash('sha256')
    .update(JSON.stringify(['v2', day, displayName, stats, photoIds]))
    .digest('hex').slice(0, 16);
  if (day && !stats.manholeCount) return null;
  return { userId, day, xUrl: safeSocialUrl(user.x_url, X_HOSTS), displayName, ...stats, photoIds, version };
});

export type PublicYearRecap = NonNullable<Awaited<ReturnType<typeof loadPublicYearRecap>>>;
