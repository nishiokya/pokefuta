import Link from 'next/link';
import { ArrowRight, Camera, MapPin } from 'lucide-react';
import { storage } from '@/lib/storage';
import { readTripSelection, tripPhotos } from '@/lib/public-trip';
import { summarizeTrip } from '@/lib/trip-card';
import { feedPage, feedPrefix } from '@/lib/trip-feed';
import { tripCardUrl } from '@/lib/trip-style';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'みんなのポケふた旅', robots: { index: false, follow: false } };

async function loadFeed(before?: string) {
  if (!storage.listObjects) throw new Error('Storage listing unavailable');
  const { entries, next } = feedPage(await storage.listObjects(feedPrefix), before);
  const selections = await Promise.all(entries.map(entry => readTripSelection(entry.id)));
  const ids = [...new Set(selections.flatMap(item => item?.ids ?? []))];
  const photos = ids.length ? await tripPhotos(ids) : [];
  const posts = entries.flatMap((entry, index) => {
    const input = selections[index];
    const trip = input && summarizeTrip(input, photos);
    return trip ? [{ ...entry, trip }] : [];
  });
  return { posts, next };
}

const posted = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
});

export default async function Trips({ searchParams }: { searchParams: { before?: string } }) {
  const before = typeof searchParams.before === 'string' ? searchParams.before : undefined;
  const feed = await loadFeed(before).catch(() => {
    console.error('[trip-feed] load failed');
    return null;
  });
  return <main className="mx-auto max-w-xl px-4 pb-nav-safe pt-6 text-[#493829]">
    <header className="mb-6">
      <h1 className="text-2xl font-black tracking-tight">みんなのポケふた旅</h1>
      <p className="mt-2 text-sm">旅カードを開くと、写真と訪れた街を見られます。</p>
      <div className="mt-4 flex items-center justify-between gap-2">
        <a href="/trips/" className="text-sm font-bold text-[#246760] underline underline-offset-4">{before ? '最新の投稿へ' : '新しい投稿順'}</a>
        <Link href="/visits/trip" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#246760] px-4 text-sm font-bold text-white">
          <Camera size={17} />自分の旅を投稿
        </Link>
      </div>
    </header>
    {!feed ? <p role="alert">読み込めませんでした。<a className="underline" href="/trips/">再読み込み</a></p> :
      <>
        {!feed.posts.length && <p className="rounded-2xl bg-white p-6 text-sm">
          {before || feed.next ? 'このページには表示できる投稿がありません。' : 'まだ投稿はありません。スタンプ帳の「旅の記録」から旅カードを作って投稿できます。'}
        </p>}
        <ol className="space-y-6">
          {feed.posts.map(({ id, modified, trip }, index) => {
            const path = '/trips/' + id;
            const portrait = trip.format === 'portrait';
            return <li key={id}>
              <Link prefetch={false} href={path} className="block overflow-hidden rounded-2xl border border-[#e8deca] bg-white shadow-sm">
                <div className="p-4">
                  <time className="text-xs text-[#75624e]" dateTime={new Date(modified).toISOString()}>{posted.format(modified)} 投稿</time>
                  <h2 className="mt-1 break-words text-lg font-bold">{trip.title}</h2>
                </div>
                <img src={tripCardUrl(path, trip.format)} loading={index ? 'lazy' : 'eager'}
                  width={portrait ? 1080 : 1200} height={portrait ? 1350 : 630}
                  className="block w-full bg-[#f5f1e9]" alt={trip.title + 'の旅カード'} />
                <div className="flex items-center justify-between gap-2 p-4 text-sm">
                  <div><p className="flex items-center gap-1 font-bold"><MapPin size={15} />{trip.location}</p>
                    <p className="mt-1 text-xs">{trip.stats}</p></div>
                  <span className="flex shrink-0 items-center gap-1 font-bold text-[#246760]">写真{trip.photos.length}枚を見る<ArrowRight size={16} /></span>
                </div>
              </Link>
            </li>;
          })}
        </ol>
        {feed.next && <a className="my-6 block rounded-xl bg-white p-4 text-center font-bold" href={'/trips/?before=' + feed.next}>以前の投稿を見る</a>}
      </>}
  </main>;
}
