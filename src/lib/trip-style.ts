export const styles = { journal: '旅行雑誌', diary: '日記', archive: 'コレクション' } as const;
export type TripStyle = keyof typeof styles;
export type TripFormat = 'wide' | 'portrait';
export function tripCardUrl(path: string, format: TripFormat = 'wide') {
  return path + (format === 'portrait' ? '/card?format=portrait' : '/card');
}

export function tripShareText({ title, stats, caption }: { title: string; stats: string; caption?: string }) {
  return caption || title + '！ ' + stats;
}

export const TITLE_LIMIT = 24;
export const isTripStyle = (value: unknown): value is TripStyle =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(styles, value);

export function suggestedStyle(photos: { plush?: boolean; lid?: number }[]): TripStyle {
  if (photos.some(p => p.plush)) return 'diary';
  return new Set(photos.map(p => p.lid).filter(Boolean)).size >= 4 ? 'archive' : 'journal';
}

export function movePhoto(ids: string[], from: number, to: number) {
  if (from < 0 || to < 0 || from >= ids.length || to >= ids.length || from === to) return ids;
  const result = [...ids];
  result.splice(to, 0, ...result.splice(from, 1));
  return result;
}

// 旅行雑誌の画像処理とカード描画で同じ寸法を使う。
export function journalPhotoSide(portrait: boolean, count: number, index: number) {
  if (index > 0) return portrait ? 280 : 224;
  if (!portrait) return 630;
  return count === 1 ? 984 : 686;
}
