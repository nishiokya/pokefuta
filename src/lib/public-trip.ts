import 'server-only';
import { cache } from 'react';
import { createAnonClient } from '@/lib/supabase/anon';
import { storage } from '@/lib/storage';
import { selection, summarizeTrip, uuid, type TripPhoto, type TripSelection } from './trip-card';

export const tripKey = (id: string) => `trips/v1/${id}.json`;

export async function tripPhotos(ids: string[]) {
  const { data, error } = await createAnonClient().from('photo')
    .select('id, storage_key, manhole_id, visit:visit_id!inner(user_id,is_public,shot_at), manhole:manhole_id(prefecture,municipality,pokemons)')
    .in('id', ids).eq('visit.is_public', true);
  if (error) throw new Error('公開写真を取得できませんでした');
  return data as unknown as TripPhoto[];
}

export async function resolveTrip(input: TripSelection, owner?: string) {
  return summarizeTrip(input, await tripPhotos(input.ids), owner);
}

export async function readTripSelection(id: string) {
  if (!uuid.test(id)) return null;
  const { url } = await storage.getSignedUrl(tripKey(id), 60);
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('旅の記録を取得できませんでした');
  return selection(await response.json());
}

// cache は同一リクエストの metadata と本文だけで共有する。
export const loadTrip = cache(async (id: string) => {
  const input = await readTripSelection(id);
  return input ? resolveTrip(input) : null;
});
