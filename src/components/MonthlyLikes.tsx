'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import PhotoLikeButton from '@/components/PhotoLikeButton';
import { createBrowserClient } from '@/lib/supabase/client';
import type { MonthlyLikes } from '@/lib/like-gallery';
import { manholePhotoHref } from '@/lib/manhole-photo-link';

function useMonthlyLikes() {
  const [data, setData] = useState<MonthlyLikes | null>();
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/likes/monthly', { credentials: 'omit', signal: controller.signal })
      .then(res => res.ok ? res.json() : null)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setData(null); });
    return () => controller.abort();
  }, []);
  return data;
}

export function MonthlyLikesCard({ month }: { month: 'this' | 'last' }) {
  const data = useMonthlyLikes();
  const photos = data?.[month].slice(0, 3);
  return (
    <Link href={month === 'last' ? '/ranking/likes?month=last' : '/ranking/likes'} prefetch={false}
      className="group flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg border-2 border-[#E79997] bg-gradient-to-br from-[#FFFDFC] to-[#FFDFDB] px-1 py-2 text-center shadow-sm hover:shadow-md sm:py-3">
      <span className="whitespace-nowrap text-[clamp(10px,3.3vw,16px)] font-extrabold text-[#4A4A4A]">月間いいねランキング</span>
      <span className="text-[10px] font-bold text-[#A34239] sm:text-xs">{month === 'last' ? '先月' : '今月'}の人気写真 TOP3</span>
      <span className="flex min-h-[58px] w-full items-center justify-center gap-1 sm:min-h-[72px] sm:gap-3">
        {photos?.length ? photos.map(photo => (
          <span key={photo.photoId} className="flex w-[30%] max-w-[54px] flex-col items-center">
            <img src={`/api/photo/${photo.photoId}?size=small`} alt={photo.place} width={54} height={54}
              className="aspect-square w-full rounded-md bg-[#EFE4CC] object-cover shadow-sm" />
            <span className="mt-0.5 text-[10px] font-bold text-[#B5483C]">♥ {photo.count}</span>
          </span>
        )) : <span className="text-xs text-[#874039]">{data === undefined ? '読み込み中…' : data === null ? '一覧で確認' : 'まだいいねがありません'}</span>}
      </span>
      <span className="text-[11px] font-bold text-[#7B63A8] group-hover:underline">すべて見る ›</span>
    </Link>
  );
}

export function MonthlyLikesList({ initialMonth }: { initialMonth: 'this' | 'last' }) {
  const data = useMonthlyLikes();
  const [month, setMonth] = useState(initialMonth);
  const [viewer, setViewer] = useState<string | null>(null);
  useEffect(() => {
    const { data: { subscription } } = createBrowserClient().auth.onAuthStateChange((_, session) => {
      setViewer(session?.user.id ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);
  return (
    <>
      <div className="flex gap-2">
        {(['this', 'last'] as const).map(value => (
          <button key={value} type="button" aria-pressed={month === value} onClick={() => setMonth(value)}
            className="rounded-full border border-[#E9DFC7] bg-white px-6 py-2 text-sm font-bold aria-pressed:border-[#B5483C] aria-pressed:bg-[#B5483C] aria-pressed:text-white">
            {value === 'this' ? '今月' : '先月'}
          </button>
        ))}
      </div>
      {data === undefined ? <p role="status">読み込み中…</p> : !data ? (
        <p>ランキングを読み込めませんでした。<button className="underline" onClick={() => window.location.reload()}>再試行</button></p>
      ) : !data[month].length ? <p>この月はまだいいねがありません。</p> : (
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {data[month].map(photo => (
            <li key={photo.photoId} className="relative min-w-0">
              <Link prefetch={false} href={manholePhotoHref(photo.manholeId, photo.photoId)}
                className="block overflow-hidden rounded-xl border border-[#E9DFC7] bg-[#FFFDF7] shadow-sm hover:shadow-md">
                <div className="relative">
                  <img src={`/api/photo/${photo.photoId}?size=small`} alt="" loading="lazy" width={320} height={320}
                    className="aspect-square w-full bg-[#EFE4CC] object-cover" />
                  <span className="absolute left-2 top-2 rounded-full bg-[#FFF3CC] px-2 py-1 text-xs font-bold shadow">{photo.rank}位</span>
                </div>
                <div className="px-3 py-2 text-sm font-bold">
                  <p className="truncate">{photo.place}</p>
                  <p className="text-xs text-[#B5483C]">{photo.count} いいね</p>
                </div>
              </Link>
              {/* 月間の集計値と、今の自分のいいね状態は別々に表示する。 */}
              <div className="absolute right-2 top-2">
                <PhotoLikeButton key={viewer} visitId={photo.visitId} isLoggedIn={Boolean(viewer)}
                  variant="ranking" initialCount={0}
                  loginHref={`/login?redirect=${encodeURIComponent(month === 'last' ? '/ranking/likes?month=last' : '/ranking/likes')}`} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
