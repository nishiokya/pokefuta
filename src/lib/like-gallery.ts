export type LikeView = 'weekly' | 'received' | 'sent';
export type LikeCard = {
  visitId: string;
  photoId: string;
  manholeId: number;
  place: string;
  date: string;
  count: number;
};
export type LikeGallery = { total: number; cards: LikeCard[] };
export type Reaction = {
  user_id: string;
  visit_id: string;
  created_at: string;
  visit: {
    user_id: string;
    manhole_id: number;
    photo: { id: string }[];
    manhole: { prefecture: string; municipality: string };
  };
};

// 入力は新着順。1回の訪問に写真が複数あっても、いいねは訪問単位。
export function summarizeLikes(rows: Reaction[], view: LikeView | 'monthly'): LikeGallery {
  const byVisit = new Map<string, LikeCard>();
  let total = 0;
  for (const row of rows) {
    const { visit } = row;
    if (!visit?.photo[0] || !visit.manhole) continue;
    if (view !== 'sent' && visit.user_id === row.user_id) continue;
    total++;
    const existing = byVisit.get(row.visit_id);
    if (existing) {
      existing.count++;
      continue;
    }
    byVisit.set(row.visit_id, {
      visitId: row.visit_id,
      photoId: visit.photo[0].id,
      manholeId: visit.manhole_id,
      place: [visit.manhole.prefecture, visit.manhole.municipality].filter(Boolean).join(' / '),
      date: row.created_at,
      count: 1,
    });
  }
  const cards = [...byVisit.values()];
  if (view === 'weekly' || view === 'monthly') cards.sort((a, b) => b.count - a.count);
  if (view === 'monthly') return { total, cards: cards.slice(0, 30) };
  return { total, cards: view === 'sent' ? cards : cards.slice(0, 6) };
}

export function likeMonths(now: Date) {
  // 日本時間の月初を UTC の境界に戻す。Date.UTC が年越しも正規化する。
  const jst = new Date(now.getTime() + 9 * 3600000);
  const start = (offset: number) => new Date(Date.UTC(
    jst.getUTCFullYear(), jst.getUTCMonth() + offset, 1, -9
  )).toISOString();
  return { last: start(-1), current: start(0), next: start(1) };
}

export function rankPhotos(rows: Reaction[]) {
  const { cards } = summarizeLikes(rows, 'monthly');
  let rank = 0;
  return cards.map(({ visitId, photoId, manholeId, place, count }, index) => {
    if (cards[index - 1]?.count !== count) rank = index + 1;
    return { visitId, photoId, manholeId, place, count, rank };
  });
}

export type MonthlyLikes = Record<'this' | 'last', ReturnType<typeof rankPhotos>>;
