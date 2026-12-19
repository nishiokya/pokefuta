import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import ShareButtons from '@/components/ShareButtons';
import GuestOnly from '@/components/users/GuestOnly';
import { SITE_NAME, SITE_URL } from '@/lib/constants';
import { loadPublicYearRecap } from '@/lib/public-year-recap';
import { RECAP_YEAR } from '@/lib/year-recap';

export const dynamic = 'force-dynamic';

type Props = { params: { userId: string } };

const recapPath = (userId: string) => `/users/${encodeURIComponent(userId)}/recap/${RECAP_YEAR}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const recap = await loadPublicYearRecap(params.userId);
  if (!recap) return { title: SITE_NAME, robots: { index: false } };
  const url = SITE_URL + recapPath(recap.userId);
  const title = `${recap.displayName}の${RECAP_YEAR}年ポケふた旅`;
  const description = `ポケふた${recap.manholeCount}枚、${recap.prefectures.length}都道府県、${recap.pokemonCount}種類のポケモンに会いました。`;
  const images = [{ url: `${url}/opengraph-image?v=${recap.version}`, width: 1200, height: 630, alt: title }];
  return {
    title,
    description,
    robots: { index: false, follow: true },
    openGraph: { title, description, url, siteName: SITE_NAME, images },
    twitter: { card: 'summary_large_image', title, description, images },
  };
}

export default async function YearRecapPage({ params }: Props) {
  const recap = await loadPublicYearRecap(params.userId);
  if (!recap) notFound();
  const path = recapPath(recap.userId);
  const imagePath = `${path}/opengraph-image?v=${recap.version}`;

  return (
    <main className="mx-auto max-w-read px-4 pb-nav-safe pt-5 text-[#4F3828]">
      <Link className="text-sm font-bold underline" href={`/users/${encodeURIComponent(recap.userId)}`}>
        {recap.displayName}のスタンプ帳
      </Link>
      <h1 className="mt-4 text-2xl font-extrabold">{RECAP_YEAR}年のポケふた旅</h1>
      <p className="mt-1 text-sm">{recap.displayName}さんの公開訪問記録</p>
      {recap.manholeCount > 0 ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imagePath} alt={`${recap.manholeCount}枚のポケふた・${recap.prefectures.length}都道府県・${recap.pokemonCount}種類のポケモン`} width={1200} height={630} className="mt-4 h-auto w-full rounded-xl shadow-sm" />
          <ShareButtons
            className="mt-4"
            label="この振り返りを共有する"
            shareText={`${recap.displayName}の${RECAP_YEAR}年ポケふた旅！\n${recap.manholeCount}枚・${recap.prefectures.length}都道府県・${recap.pokemonCount}種類のポケモン`}
            shareUrl={`${SITE_URL}${path}?v=${recap.version}`}
            hashtags={['ポケふた旅2026']}
            campaign="year_recap_2026"
            analyticsParams={{ surface: 'year_recap' }}
          />
          <a href={imagePath} download="pokefuta-2026.png" className="mt-3 block text-center text-sm font-bold underline">カード画像を保存する</a>
          <section className="mt-6 rounded-xl bg-white/70 p-4">
            <h2 className="font-bold">訪れた都道府県</h2>
            <ul className="mt-2 flex flex-wrap gap-2 text-sm">
              {recap.prefectures.map((prefecture) => <li key={prefecture} className="rounded bg-[#F6EEDC] px-2 py-1">{prefecture}</li>)}
            </ul>
          </section>
        </>
      ) : (
        <p className="mt-6 rounded-xl bg-white/70 p-4 text-sm">{RECAP_YEAR}年の公開訪問記録がまだありません。</p>
      )}
      <GuestOnly fallback={
        <Link href="/visits" className="mt-6 block rounded-lg bg-[#7B63A8] px-4 py-3 text-center text-sm font-bold text-white">
          自分のスタンプ帳を見る
        </Link>
      }>
        <Link href="/visits" className="mt-6 block rounded-lg bg-[#7B63A8] px-4 py-3 text-center text-sm font-bold text-white">
          自分のスタンプ帳を作る（無料）
        </Link>
      </GuestOnly>
    </main>
  );
}
