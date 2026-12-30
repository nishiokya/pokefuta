import { tripCardUrl, tripShareText } from '@/lib/trip-style';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SITE_URL, SITE_NAME } from '@/lib/constants';
import { loadTrip } from '@/lib/public-trip';
import TripDownloads from '@/components/TripDownloads';
import ShareButtons from '@/components/ShareButtons';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params;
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

export default async function TripPage(props: Props) {
  const params = await props.params;
  const trip = await loadTrip(params.id);
  if (!trip) notFound();
  const path = '/trips/' + params.id;
  const stops = Array.from(new Map(trip.photos.map(photo => [photo.manhole_id, photo.manhole])).entries());
  const portrait = trip.format === 'portrait';
  return (
    <main className="mx-auto max-w-2xl px-4 pb-nav-safe pt-6 text-[#4F3828]">
      <h1 className="text-2xl font-black">{trip.title}</h1>
      {trip.date && <p className="mt-1 text-sm">{trip.date}</p>}
      <p className="my-3 font-bold">{trip.stats}</p>
      <img src={tripCardUrl(path, trip.format)} width={portrait ? 1080 : 1200} height={portrait ? 1350 : 630} alt={trip.title + 'の写真カード'} className="w-full rounded-xl shadow" />
      <ShareButtons label="旅ページのリンクを共有" className="mt-4" shareText={tripShareText(trip)} shareUrl={SITE_URL + path} campaign="trip_card" analyticsParams={{ trip_template: trip.template, card_format: trip.format }} />
      <TripDownloads path={path} template={trip.template} />
      <section className="mt-6 rounded-xl bg-white px-4 py-3">
        <h2 className="font-bold">この旅のポケふたを見に行く</h2>
        <ul className="mt-2 divide-y divide-[#ede4d3]">
          {stops.map(([id, place]) => (
            <li key={id}>
              <Link prefetch={false} href={'/manhole/' + id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <span><b>{place?.prefecture}{place?.municipality}</b>
                  <span className="block">{place?.pokemons?.join('・')}</span>
                </span>
                <span className="shrink-0 font-bold text-[#246760]">場所を見る →</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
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
