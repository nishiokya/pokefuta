import { uuid } from './trip-card';

export const feedPrefix = 'trip-feed/v1/';
export const feedKey = (id: string) => feedPrefix + id;
export const feedPageSize = 8;

// 同じ秒の投稿もIDで順序を固定。新しい投稿が増えてもページ境界をずらさない。
export function feedPage(objects: { key: string; modified: number }[], before?: string) {
  const cursor = before?.match(/^(\d{13})_(.+)$/);
  const valid = cursor && uuid.test(cursor[2]) ? cursor : null;
  const posts = objects.flatMap(({ key, modified }) => {
    const id = key.slice(feedPrefix.length);
    if (!key.startsWith(feedPrefix) || !uuid.test(id) || !Number.isFinite(modified)) return [];
    if (valid && (modified > Number(valid[1]) || (modified === Number(valid[1]) && id >= valid[2]))) return [];
    return [{ id, modified }];
  }).sort((a, b) => b.modified - a.modified || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  const entries = posts.slice(0, feedPageSize);
  const last = entries[entries.length - 1];
  return { entries, next: posts.length > feedPageSize ? last.modified + '_' + last.id : null };
}
