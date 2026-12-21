import { getVerifiedUser } from '@/lib/supabase/verified-user';
import { createServerClient } from '@/lib/supabase/server';
import { storage } from '@/lib/storage';
import { feedKey } from '@/lib/trip-feed';
import TripFeedButton from '@/components/TripFeedButton';
import { tripCardUrl, tripShareText } from '@/lib/trip-style';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SITE_URL, SITE_NAME } from '@/lib/constants';
import { loadTrip } from '@/lib/public-trip';
import TripDownloads from '@/components/TripDownloads';
import ShareButtons from '@/components/ShareButtons';

export const dynamic = 'force-dynamic';
type Props = { params: { id: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const trip = await loadTrip(params.id);
  const robots = { index: false, follow: false };
  if (!trip) return { title: '旅の記録が見つかりません', robots };
  const url = SITE_URL + '/trips/' + params.id;
  const title = trip.title;
  const description = [trip.date, trip.stats].filter(Boolean).join(' ｜ ');
  const images = [{ url: tripCardUrl(url), width: 1200, height: 630, alt: title }];
  return { title, description, robots, alternates: { canonical: url },
    openGraph: { title, description, url, images, siteName: SITE_NAME },
    twitter: { card: 'summary_large_image', title, description, images } };
}

export default async function TripPage({ params }: Props) {
  const trip = await loadTrip(params.id);
  if (!trip) notFound();
  const user = await getVerifiedUser(createServerClient());
  const owner = user && user.id === trip.photos[0].visit?.user_id;
  const listed = owner ? await storage.exists?.(feedKey(params.id)) : false;
  const path = '/trips/' + params.id;
  const portrait = trip.format === 'portrait';
  return (
    <main className="mx-auto max-w-2xl px-4 pb-nav-safe pt-6 text-[#4F3828]">
      <a href="/trips/" className="mb-3 inline-block text-sm font-bold text-[#246760]">← みんなのポケふた旅</a>
      <h1 className="text-2xl font-black">{trip.title}</h1>
      {trip.date && <p className="mt-1 text-sm">{trip.date}</p>}
      <p className="my-3 font-bold">{trip.stats}</p>
      <img src={tripCardUrl(path, trip.format)} width={portrait ? 1080 : 1200} height={portrait ? 1350 : 630} alt={trip.title + 'の写真カード'} className="w-full rounded-xl shadow" />
      <ShareButtons className="mt-4" shareText={tripShareText(trip)} shareUrl={SITE_URL + path} campaign="trip_card" analyticsParams={{ trip_template: trip.template, card_format: trip.format }} />
      {owner && <TripFeedButton id={params.id} initial={!!listed} />}
      <TripDownloads path={path} template={trip.template} />
      <h2 className="mt-7 text-lg font-bold">旅のアルバム</h2>
      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {trip.photos.map(p => (
          <li key={p.id}>
            <Link prefetch={false} href={'/p/' + p.id} className="block text-sm">
              <img src={'/api/photo/' + p.id + '?size=small'} loading="lazy" alt="" className="mb-2 aspect-square w-full rounded-xl object-cover" />
              <b>{p.manhole?.prefecture}{p.manhole?.municipality}</b>
              <div>{p.manhole?.pokemons?.join('・')}</div>
            </Link>
          </li>
        ))}
      </ul>
      <section className="my-7 rounded-xl bg-white p-4">
        <h2 className="font-bold">次の旅を計画する</h2>
        {trip.routes.map(r => <a key={r.slug} className="block py-2 underline" href={'https://data.pokefuta.com/trip/' + r.slug + '/'}>{r.name}のモデルルートを見る →</a>)}
        <a className="block py-2 underline" href="https://data.pokefuta.com/trip/">全国のモデルルートを見る →</a>
        <Link className="mt-3 block rounded-lg bg-[#246760] p-3 text-center font-bold text-white" href="/visits/trip">自分の旅カードを作る</Link>
      </section>
    </main>
  );
}
