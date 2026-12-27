import { NextResponse } from 'next/server';
import { createAnonClient } from '@/lib/supabase/anon';

/**
 * トップページのヒーロー「月間ランキング」カード用の上位3人。
 *
 * get_monthly_first_visits() は呼ぶたびに公開訪問を集計し直す（1回 1秒弱）。
 * トップの表示ごとに呼ばないよう、anon クライアント（クッキーを読まない）で取り、
 * CDN に1時間持たせる。anon なので本人の行（is_me）は返らず、上位だけになる。
 *
 * 今月の記録がまだ無い（月初）ときは先月の上位を返し、month で知らせる。
 */
export const dynamic = 'force-dynamic';

const CACHE = 'public, s-maxage=3600, stale-while-revalidate=3600';

export type MonthlyTopEntry = {
  public_user_id: string;
  display_name: string | null;
  place: number;
  total: number;
  /** アイコンを選んでいない人の代わりの写真（その月に新規に数えたふた） */
  photo_id: string | null;
};

export type MonthlyTopResponse = {
  month: 'this' | 'last' | null;
  month_start: string | null;
  top: MonthlyTopEntry[];
};

function tokyoMonthStart(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit' })
    .formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  return `${year}-${month}-01`;
}

export async function GET() {
  const empty: MonthlyTopResponse = { month: null, month_start: null, top: [] };
  try {
    const supabase = createAnonClient();
    const { data, error } = await supabase.rpc('get_monthly_first_visits');
    if (error || !Array.isArray(data)) {
      if (error) console.error('get_monthly_first_visits failed:', error.message);
      // 失敗はキャッシュさせない
      return NextResponse.json(empty, { headers: { 'Cache-Control': 'no-store' } });
    }

    const current = tokyoMonthStart();
    // 記録の無い月も public_user_id が null の行が1行返るので、順位の入った行がある月だけを候補にする
    const months = Array.from(new Set(data.filter((row) => row.public_user_id && row.place != null).map((row) => row.month_start)))
      .sort()
      .reverse();
    const month_start = months.includes(current) ? current : (months[0] ?? null);
    const top: MonthlyTopEntry[] = [];
    for (const row of data) {
      if (row.month_start !== month_start || !row.public_user_id || row.place == null || row.total == null) continue;
      if (row.place > 3) continue;
      top.push({ public_user_id: row.public_user_id, display_name: row.display_name, place: row.place, total: row.total, photo_id: row.photo_id ?? null });
    }
    top.sort((a, b) => a.place - b.place || (a.display_name ?? '').localeCompare(b.display_name ?? ''));
    top.splice(3);

    const body: MonthlyTopResponse = {
      month: month_start === null ? null : month_start === current ? 'this' : 'last',
      month_start,
      top,
    };
    return NextResponse.json(body, { headers: { 'Cache-Control': CACHE } });
  } catch (error) {
    console.error('monthly-top failed:', error);
    return NextResponse.json(empty, { headers: { 'Cache-Control': 'no-store' } });
  }
}
