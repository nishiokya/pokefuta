'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createBrowserClient } from '@/lib/supabase/client';
import type { Database } from '@/types/database';

type Rows = Database['public']['Functions']['get_monthly_first_visits']['Returns'];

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
                <span className="min-w-0 flex-1 truncate">{r.display_name?.trim() || 'トレーナー'}</span>
                <b className="tabular-nums">{r.total}枚</b>
              </Link>
            </li>
          ))}
        </ol>
      ) : <p>この月の新規訪問はありません。</p>}
      {me && <p className="rounded-lg bg-[#f3eefb] p-3 font-bold">あなたは{me.place}位（{me.total}枚）</p>}
      <p className="text-xs leading-relaxed text-[#6A4D36]">
        先月の順位も投稿や公開設定の変更で変わります。掲載を希望されない方は
        <Link href="/about#contact" className="underline">お問い合わせ</Link>へ。
      </p>
    </div>
  );
}
