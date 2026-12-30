import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import ShareButtons from '@/components/ShareButtons';
import { SITE_URL } from '@/lib/constants';
import { loadPublicYearRecap, type PublicYearRecap } from '@/lib/public-year-recap';
import TripActions from './TripActions';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ userId: string; day: string }> };

function details(recap: PublicYearRecap) {
  const path = `/users/${recap.userId}/trips/${recap.day}`;
  const where = recap.prefectures.length <= 3 ? recap.prefectures.join('・') : `${recap.prefectures.length}都道府県`;
  const description = `${where ? where + 'で' : ''}ポケふた${recap.manholeCount}枚、ポケモン${recap.pokemonCount}種類に出会いました！`;
  return { path, description, image: `${path}/opengraph-image?v=${recap.version}` };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params;
  const recap = await loadPublicYearRecap(params.userId, params.day);
  if (!recap) return { robots: { index: false } };
  const { path, description, image } = details(recap);
  const title = `${recap.displayName}さんのポケふた旅｜${params.day}`;
  const images = [{ url: SITE_URL + image, width: 1200, height: 630, alt: title }];
  return { title, description, robots: { index: false }, openGraph: { title, description, url: SITE_URL + path, images },
    twitter: { card: 'summary_large_image', title, description, images } };
}

export default async function TripPage(props: Props) {
  const params = await props.params;
  const recap = await loadPublicYearRecap(params.userId, params.day);
  if (!recap) notFound();
  const { path, description, image } = details(recap);
  return (
    <main className="mx-auto max-w-read px-4 pb-nav-safe pt-5 text-[#4F3828]">
      <Link prefetch={false} className="font-bold underline" href={`/users/${recap.userId}`}>{recap.displayName}さんのスタンプ帳</Link>
      <h1 className="mt-4 text-2xl font-bold">{params.day.replaceAll('-', '/')} のポケふた旅</h1>
      <p className="my-3">{description}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image} alt={`${recap.displayName}さんの旅カード：${recap.prefectures.join('・')}、${recap.manholeCount}枚`} width={1200} height={630} className="w-full rounded-xl shadow-sm" />
      <p className="my-3 text-sm">撮影日が同じ公開記録を集計しています。記録の追加や公開設定の変更で内容が変わります。</p>
      <ShareButtons label="この旅カードを共有する" shareText={`${params.day}のポケふた旅\n${description}`}
        shareUrl={`${SITE_URL}${path}?v=${recap.version}`} campaign="trip_day" analyticsParams={{ surface: 'trip_day' }} />
      <TripActions ownerId={recap.userId} xUrl={recap.xUrl} image={image} day={params.day} />
    </main>
  );
}
