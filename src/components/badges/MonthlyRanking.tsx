'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createBrowserClient } from '@/lib/supabase/client';
import type { Database } from '@/types/database';
import { Instagram } from 'lucide-react';
import RegularBadge from '@/components/RegularBadge';
import XLogo from '@/components/XLogo';
import RankAvatar from '@/components/badges/RankAvatar';
import { pickTopMonth, rankedMonths } from '@/lib/monthly-ranking';
import { INSTAGRAM_HOSTS, X_HOSTS, safeSocialUrl } from '@/lib/social-url';
import { REGULAR_EXCLUDED_PUBLIC_IDS, regularTierForCount, type RegularTier } from '@/lib/regular-badges';

type Rows = Database['public']['Functions']['get_monthly_first_visits']['Returns'];

/** 称号は累計枚数から決める（regulars.json と同じ数え方。日次の焼き込みを待たずに今の枚数で出す） */
function tierOf(row: Rows[number]): RegularTier | null {
  if (row.all_total === null || !row.public_user_id || REGULAR_EXCLUDED_PUBLIC_IDS.has(row.public_user_id)) return null;
  return regularTierForCount(row.all_total).current;
}

/** 公開プロフィールの X / Instagram。行のリンク（スタンプ帳）の外に置く（a の入れ子を作らない） */
function SocialLinks({ row }: { row: Rows[number] }) {
  const x = safeSocialUrl(row.x_url, X_HOSTS);
  const instagram = safeSocialUrl(row.instagram_url, INSTAGRAM_HOSTS);
  if (!x && !instagram) return null;
  const name = row.display_name?.trim() || 'トレーナー';
  const cls = 'inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#8C6A4A]/25 bg-white/75 text-[#4F3828] transition hover:border-[#B5483C]/40 hover:bg-[#F8D9C4] hover:text-[#B5483C]';
  return (
    <span className="flex shrink-0 gap-1 pr-1">
      {x && (
        <a href={x} target="_blank" rel="noopener noreferrer" aria-label={`${name}の X`} title="X" className={cls}>
          <XLogo className="h-3.5 w-3.5" />
        </a>
      )}
      {instagram && (
        <a href={instagram} target="_blank" rel="noopener noreferrer" aria-label={`${name}の Instagram`} title="Instagram" className={cls}>
          <Instagram className="h-4 w-4" />
        </a>
      )}
    </span>
  );
}

function TierBadge({ row }: { row: Rows[number] }) {
  const tier = tierOf(row);
  return tier ? <RegularBadge tier={tier} /> : null;
}

export default function MonthlyRanking() {
  const [rows, setRows] = useState<Rows | null>(null);
  const [revision, setRevision] = useState(0);
  // 本人が選んだ月。選ぶまでは null で、トップのカードと同じ月を見せる
  const [chosen, setChosen] = useState<'this' | 'last' | null>(null);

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
  const previous = (chosen ?? pickTopMonth(rankedMonths(rows))?.month) === 'last';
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
            onClick={() => setChosen(i === 1 ? 'last' : 'this')}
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
            <li key={r.public_user_id} className={`flex items-center ${r.is_me ? 'bg-[#f3eefb]' : ''}`}>
              <Link href={`/users/${encodeURIComponent(r.public_user_id)}`} prefetch={false}
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded px-2 py-3 hover:bg-[#fff2d4]">
                <span className="w-8 shrink-0 text-center font-bold tabular-nums">
                  {r.place <= 3 ? <><span aria-hidden="true">{['🥇', '🥈', '🥉'][r.place - 1]}</span><span className="sr-only">{r.place}位</span></> : `${r.place}位`}
                </span>
                <RankAvatar publicUserId={r.public_user_id} photoId={r.photo_id} size={40} />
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
              <SocialLinks row={r} />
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
        写真から撮影日時が取れなかった記録は、ランキングに含まれません。撮ってすぐ投稿した写真は、撮影日時があれば含まれます。
        累計枚数と称号には含みます。先月の順位も投稿や公開設定の変更で変わります。掲載を希望されない方は
        <Link href="/about#contact" className="underline">お問い合わせ</Link>へ。
      </p>
    </div>
  );
}
