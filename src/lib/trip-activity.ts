/**
 * スタンプ帳「旅の記録」（/visits/trip）の月別一覧と、月ごとの活動（草）で共有する数え方。
 *
 * 一覧には投稿を全部出す（1件にまとめると、残りの投稿の公開設定を変えられない）。
 * 「N件」は訪れた場所の数で、同じ蓋を同じ日に何度投稿しても1件。草の濃さは投稿の数で決める。
 * 月の区切りは閲覧しているブラウザのローカル時刻。一覧の見出しと同じ。
 */

export type TripActivityVisit = {
  manhole_id: number | null;
  manhole?: { id: number } | null;
  shot_at: string;
};

const tripManholeId = (visit: TripActivityVisit) => visit.manhole?.id ?? visit.manhole_id;

/** 一覧に出す投稿。shot_at の新しい順。蓋が無いもの・日付が読めないものは落とす */
export function listTripVisits<T extends TripActivityVisit>(visits: T[]): T[] {
  return visits
    .filter((visit) => tripManholeId(visit) && !isNaN(new Date(visit.shot_at).getTime()))
    .sort((a, b) => new Date(b.shot_at).getTime() - new Date(a.shot_at).getTime());
}

/** 訪れた場所の数（蓋×日）。listTripVisits を通したものを渡す */
export function countTripStops(visits: TripActivityVisit[]): number {
  return new Set(visits.map((visit) => `${tripManholeId(visit)}-${new Date(visit.shot_at).toDateString()}`)).size;
}

/** 「1件」。同じ場所に複数の投稿があるときだけ「1件（投稿3）」 */
export const tripCountLabel = (stops: number, posts: number) =>
  posts > stops ? `${stops}件（投稿${posts}）` : `${stops}件`;

/** 月別一覧の見出し（2026年3月）と草のマスを結ぶアンカー */
export const tripMonthAnchor = (year: number, month: number) => `trip-${year}-${month}`;

export type TripActivityYear = {
  year: number;
  /** 1月〜12月（長さ12）。stops = 訪れた場所の数、posts = 投稿の数 */
  months: { stops: number; posts: number }[];
  /** 1年の stops の合計 */
  total: number;
};

/** 年ごとに12か月の件数を並べる。新しい年が先頭。記録のない年も間を詰めずに出す */
export function monthlyTripActivity(visits: TripActivityVisit[]): TripActivityYear[] {
  const byMonth = new Map<string, TripActivityVisit[]>();
  const years: number[] = [];
  for (const visit of listTripVisits(visits)) {
    const d = new Date(visit.shot_at);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    byMonth.set(key, [...(byMonth.get(key) ?? []), visit]);
    years.push(d.getFullYear());
  }
  if (years.length === 0) return [];
  // 新しい順に並んでいるので、先頭が最新の年、末尾が最古の年
  const result: TripActivityYear[] = [];
  for (let year = years[0]; year >= years[years.length - 1]; year--) {
    const months = Array.from({ length: 12 }, (_, m) => {
      const monthVisits = byMonth.get(`${year}-${m}`) ?? [];
      return { stops: countTripStops(monthVisits), posts: monthVisits.length };
    });
    result.push({ year, months, total: months.reduce((sum, month) => sum + month.stops, 0) });
  }
  return result;
}

/** 草の濃さ（投稿の数）。0 = 記録なし、1 = 1〜3、2 = 4〜9、3 = 10以上 */
export function tripActivityLevel(count: number): 0 | 1 | 2 | 3 {
  if (count <= 0) return 0;
  if (count <= 3) return 1;
  if (count <= 9) return 2;
  return 3;
}
