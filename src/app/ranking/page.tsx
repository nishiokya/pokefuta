import type { Metadata } from 'next';
import Link from 'next/link';
import PCShell from '@/components/PCShell';
import RegularBadge from '@/components/RegularBadge';
import MonthlyRanking from '@/components/badges/MonthlyRanking';
import { SITE_NAME, SITE_URL } from '@/lib/constants';
import { REGULAR_TIER_MIN_MANHOLES, fetchRegularSnapshot } from '@/lib/regular-badges';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: `ランキング｜月間新規訪問ランキング・LEGEND トレーナー | ${SITE_NAME}`,
  description:
    'ポケふた写真館のランキングです。その月に初めて訪問したポケふたの枚数で並べる月間新規訪問ランキングと、150枚を訪問した LEGEND のトレーナーを紹介しています。',
  alternates: { canonical: `${SITE_URL}/ranking` },
  robots: { index: true, follow: true },
};

// 称号の説明（/badges）と同じ白いカード
const CARD = 'scroll-mt-20 space-y-3 rounded-[14px] border border-[#e9dfc7] bg-[#fffdf7] p-4 shadow-sm sm:p-5';

/**
 * 2026-12-27 に /badges から分けた。称号やバッジの条件の説明に、人の順位が混ざらないようにする。
 * 月間ランキングは本人の順位を含むので、ブラウザから RPC を呼ぶ（MonthlyRanking）。
 * LEGEND の一覧は tracker の regulars.json の legends で、順位にしないため枚数は出さず名前順。
 */
export default async function RankingPage() {
  const regulars = await fetchRegularSnapshot();

  return (
    <PCShell className="pb-32 pt-5 lg:pt-6">
      <main className="space-y-5">
        <header>
          <h1 className="font-pixelJp text-xl font-bold text-[#4F3828] sm:text-2xl">ランキング</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#6A4D36]">
            その月に初めて訪問したポケふたの枚数で並べる<b>月間新規訪問ランキング</b>と、
            <b>LEGEND</b> のトレーナーを紹介します。称号やバッジの条件は
            <Link href="/badges" className="mx-0.5 font-bold text-[#B5483C] underline">トレーナーカード</Link>
            にまとめています。
          </p>
          <nav aria-label="ランキングの中身" className="mt-3 flex flex-wrap gap-1.5">
            {[
              ['#ranking-monthly', '📅 月間新規訪問ランキング'],
              ['/ranking/likes', '♥ 月間いいねランキング'],
              ['#ranking-legend', '🏆 LEGEND を目指そう'],
            ].map(([href, label]) => (
              <a key={href} href={href} className="rounded-full border border-[#e9dfc7] bg-[#fffdf7] px-3 py-1 font-pixelJp text-xs font-bold text-[#6A4D36] hover:bg-[#e9dfc7]">
                {label}
              </a>
            ))}
          </nav>
        </header>

        <section id="ranking-monthly" aria-labelledby="monthly-heading" className={CARD}>
          <h2 id="monthly-heading" className="font-pixelJp text-lg font-bold text-[#4F3828]">📅 月間新規訪問ランキング</h2>
          <p className="text-sm leading-relaxed text-[#6A4D36]">
            公開中の記録から、ポケふたごとに初めて撮影した月（日本時間）を集計します。再訪は数えません。
            写真から撮影日時が取れなかった記録は、ランキングに含まれません。
          </p>
          <MonthlyRanking />
        </section>

        <section id="ranking-legend" aria-labelledby="legend-heading" className={CARD}>
          <h2 id="legend-heading" className="flex items-center gap-2 font-pixelJp text-lg font-bold text-[#4F3828]">
            <span aria-hidden="true">🏆</span>
            LEGEND を目指そう
          </h2>
          <p className="text-sm leading-relaxed text-[#6A4D36]">
            {regulars.legends.length > 0
              ? `LEGEND のトレーナーは、いま${regulars.legends.length}人です。ポケふたを${REGULAR_TIER_MIN_MANHOLES.legend}枚訪問すると LEGEND です。`
              : `ポケふたを${REGULAR_TIER_MIN_MANHOLES.legend}枚訪問すると LEGEND です。`}
          </p>
          {regulars.legends.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {regulars.legends.map((legend) => (
                <li key={legend.id}>
                  <Link
                    href={`/users/${encodeURIComponent(legend.id)}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-violet-300/60 bg-white px-3 py-1.5 text-xs font-bold text-[#4F3828] hover:bg-[#FBF6EA]"
                  >
                    <RegularBadge tier="legend" size="icon" />
                    {legend.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </PCShell>
  );
}
