export function tripDay(shotAt: string | null | undefined) {
  if (!shotAt) return '';
  const ms = Date.parse(shotAt);
  return Number.isFinite(ms) ? new Date(ms + 9 * 3600000).toISOString().slice(0, 10) : '';
}

export function tripRange(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const start = new Date(day + 'T00:00:00+09:00');
  if (tripDay(day + 'T00:00:00+09:00') !== day) return null;
  return { start: start.toISOString(), end: new Date(start.getTime() + 86400000).toISOString() };
}

export function publicTripDays(rows: { shot_at: string; is_public?: boolean; manhole_id: number | null }[]) {
  return [...new Set(rows.filter(r => r.is_public === true && r.manhole_id != null)
    .map(r => tripDay(r.shot_at)).filter(Boolean))].sort().reverse();
}
