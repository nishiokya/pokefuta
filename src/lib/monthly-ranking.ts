/** 月初のこの日まで（日本時間）は先月の順位を先に見せる。今月はまだ数枚で、順位の意味が薄いため（2027-01-01） */
export const LAST_MONTH_UNTIL_DAY = 7;

function tokyoDate(now: Date): { monthStart: string; day: number } {
  const jst = new Date(now.getTime() + 9 * 3600000).toISOString();
  return { monthStart: `${jst.slice(0, 7)}-01`, day: Number(jst.slice(8, 10)) };
}

function showsLastMonthFirst(now: Date): boolean {
  return tokyoDate(now).day <= LAST_MONTH_UNTIL_DAY;
}

/** 順位の入った行がある月。記録の無い月も public_user_id が null の行が1行返るので、それを除く */
export function rankedMonths(rows: { month_start: string; public_user_id: string | null; place: number | null }[]): string[] {
  return Array.from(new Set(rows.filter((row) => row.public_user_id && row.place != null).map((row) => row.month_start)));
}

/**
 * トップのカードと /ranking の最初の表示に出す月。months は順位の入った行がある月（YYYY-MM-01）。
 * 出したい月に記録が無ければ、もう一方の月を出す。
 */
export function pickTopMonth(months: string[], now = new Date()): { monthStart: string; month: 'this' | 'last' } | null {
  const current = tokyoDate(now).monthStart;
  const last = months.filter((month) => month < current).sort().pop();
  const hasCurrent = months.includes(current);
  if (last && (showsLastMonthFirst(now) || !hasCurrent)) return { monthStart: last, month: 'last' };
  return hasCurrent ? { monthStart: current, month: 'this' } : null;
}
