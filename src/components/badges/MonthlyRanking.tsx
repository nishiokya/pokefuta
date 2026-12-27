'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createBrowserClient } from '@/lib/supabase/client';
import type { Database } from '@/types/database';
import RegularBadge from '@/components/RegularBadge';
import { REGULAR_EXCLUDED_PUBLIC_IDS, regularTierForCount, type RegularTier } from '@/lib/regular-badges';

type Rows = Database['public']['Functions']['get_monthly_first_visits']['Returns'];

/** 称号は累計枚数から決める（regulars.json と同じ数え方。日次の焼き込みを待たずに今の枚数で出す） */
function tierOf(row: Rows[number]): RegularTier | null {
  if (row.all_total === null || !row.public_user_id || REGULAR_EXCLUDED_PUBLIC_IDS.has(row.public_user_id)) return null;
  return regularTierForCount(row.all_total).current;
}

function TierBadge({ row }: { row: Rows[number] }) {
  const tier = tierOf(row);
  return tier ? <RegularBadge tier={tier} /> : null;
}

export default function MonthlyRanking() {
  const [rows, setRows] = useState<Rows | null>(null);
  const [revision, setRevision] = useState(0);
  const [previous, setPrevious] = useState(false);

  // 本人の順位を含むため、共有キャッシュには入れない。
  useEffect(() => {
    const client = createBrowserClient() as unknown as SupabaseClient<Database>;
    const controller = new AbortController();
    let request = 0;
    let current: string | null | undefined;
    const { data: { subscription } } = client.auth.onAuthStateChange((_, session) => {
      const id = session?.user.id ?? null;
      if (current === id) return;
      current = id;
      const version = ++request;
      setRows(null);
      // 認証コールバックの外で RPC を実行する。
      setTimeout(async () => {
        if (controller.signal.aborted || version !== request) return;
        const { data } = await client.rpc('get_monthly_first_visits').abortSignal(controller.signal);
        if (!controller.signal.aborted && version === request) setRows(data ?? []);
      }, 0);
    });
    return () => {
      controller.abort();
      subscription.unsubscribe();
    };
  }, [revision]);

  if (!rows) return <p role="status" className="text-sm">ランキングを読み込んでいます…</p>;
  if (!rows.length) return (
    <p role="status" className="text-sm text-[#6A4D36]">
      ランキングを取得できませんでした。<button className="underline" onClick={() => setRevision((n) => n + 1)}>再読み込み</button>
    </p>
  );
  // 両月とも空でも1行ずつ返り、当月が先頭。
  const month_start = previous ? rows[rows.length - 1].month_start : rows[0].month_start;
  const selected = rows.filter((row) => row.month_start === month_start);
  const [year, month] = month_start.split('-');
  const leaders = selected.filter(
    (r): r is Rows[number] & { public_user_id: string; place: number } =>
      r.public_user_id !== null && r.place !== null && r.place <= 10
  );
  const me = selected.find((r) => r.is_me);

  return (
    <div className="space-y-3 text-sm text-[#4F3828]">
      <div role="group" aria-label="集計月" className="flex rounded-lg bg-[#f1ebdd] p-1">
        {['今月', '先月'].map((label, i) => (
          <button key={label} type="button" aria-pressed={previous === (i === 1)}
            onClick={() => setPrevious(i === 1)}
            className="flex-1 rounded-md py-2.5 font-bold aria-pressed:bg-white aria-pressed:text-[#704595] aria-pressed:shadow-sm">
            {label}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="flex items-center justify-between font-bold">
        <span>{year}年{Number(month)}月</span>
        <span className="text-xs">上位10位（同順位を含む）</span>
      </div>
      {leaders.length ? (
        <ol className="divide-y divide-[#e9dfc7]">
          {leaders.map((r) => (
            <li key={r.public_user_id} className={r.is_me ? 'bg-[#f3eefb]' : ''}>
              <Link href={`/users/${encodeURIComponent(r.public_user_id)}`} prefetch={false}
                className="flex items-center gap-3 rounded px-2 py-3 hover:bg-[#fff2d4]">
                <span className="w-10 shrink-0 text-center font-bold tabular-nums">
                  {r.place <= 3 ? <><span aria-hidden="true">{['🥇', '🥈', '🥉'][r.place - 1]}</span><span className="sr-only">{r.place}位</span></> : `${r.place}位`}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate">{r.display_name?.trim() || 'トレーナー'}</span>
                    <TierBadge row={r} />
                  </span>
                  {r.all_total !== null && (
                    <span className="block text-xs text-[#6A4D36] tabular-nums">累計{r.all_total}枚</span>
                  )}
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-[10px] text-[#6A4D36]">新規</span>
                  <b className="tabular-nums">{r.total}枚</b>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      ) : <p>この月の新規訪問はありません。</p>}
      {me && (
        <p className="rounded-lg bg-[#f3eefb] p-3 font-bold">
          あなたは{me.place}位（新規{me.total}枚{me.all_total !== null && `・累計${me.all_total}枚`}）
        </p>
      )}
      <p className="text-xs leading-relaxed text-[#6A4D36]">
        写真から撮影日時が取れなかった記録（撮影日時が投稿した時刻とほぼ同じもの）は、ランキングに含まれません。
        累計枚数と称号には含みます。先月の順位も投稿や公開設定の変更で変わります。掲載を希望されない方は
        <Link href="/about#contact" className="underline">お問い合わせ</Link>へ。
      </p>
    </div>
  );
}
