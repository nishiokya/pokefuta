import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { summarizeLikes, type Reaction } from './like-gallery';

type Scope = { view: 'weekly' } | { view: 'received' | 'sent'; userId: string };

export async function loadLikeGallery(client: SupabaseClient<Database>, scope: Scope) {
  return summarizeLikes(await loadReactions(client, scope), scope.view);
}

export async function loadReactions(client: SupabaseClient<Database>, scope: Scope | { view: 'monthly'; start: string; end: string }) {
  const rows: Reaction[] = [];
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const size = 500;
  for (let offset = 0; ; offset += size) {
    let query = client.from('visit_like')
      .select(`id, visit_id, user_id, created_at,
        visit!inner(user_id, manhole_id, photo!inner(id), manhole!inner(prefecture, municipality))`)
      .eq('visit.is_public', true);
    if (scope.view === 'weekly') query = query.gte('created_at', since);
    else if (scope.view === 'monthly') query = query.gte('created_at', scope.start).lt('created_at', scope.end);
    else if (scope.view === 'received') query = query.eq('visit.user_id', scope.userId).neq('user_id', scope.userId);
    else query = query.eq('user_id', scope.userId);
    const { data, error } = await query.order('created_at', { ascending: false })
      .order('id')
      .order('is_landscape', { referencedTable: 'visit.photo' })
      .order('created_at', { referencedTable: 'visit.photo', ascending: false })
      .order('id', { referencedTable: 'visit.photo', ascending: false })
      .limit(1, { referencedTable: 'visit.photo' }).range(offset, offset + size - 1);
    if (error) throw error;
    rows.push(...(data as unknown as Reaction[]));
    if (data.length < size) break;
  }
  return rows;
}
