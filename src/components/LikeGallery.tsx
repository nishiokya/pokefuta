'use client';

import Link from 'next/link';
import { Heart } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatDateJaJst } from '@/lib/date';
import type { LikeGallery as Gallery, LikeView } from '@/lib/like-gallery';
import { manholePhotoHref } from '@/lib/manhole-photo-link';

export default function LikeGallery({ weekly = false }: { weekly?: boolean }) {
  const section = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(!weekly);
  useEffect(() => {
    if (visible || !section.current) return;
    if (!window.IntersectionObserver) return setVisible(true);
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisible(true);
    }, { rootMargin: '400px' });
    observer.observe(section.current);
    return () => observer.disconnect();
  }, [visible]);
  const [view, setView] = useState<LikeView>(weekly ? 'weekly' : 'received');
  return (
    <section ref={section} aria-label={weekly ? '週間人気写真' : 'いいね'} className={`rounded-xl border border-[#E9DFC7] bg-[#FFFDF7] p-4 text-[#4F3828] ${weekly ? 'mt-8' : ''}`}>
      {weekly ? (
        <h2 className="flex items-center gap-2 font-extrabold">
          <Heart className="h-5 w-5 fill-current text-[#D94D3F]" />週間人気写真
          <span className="text-xs font-normal">直近7日間のいいね順</span>
        </h2>
      ) : (
        <div className="flex gap-1 rounded-lg bg-[#F2EBDD] p-1">
          {(['received', 'sent'] as const).map(tab => (
            <button type="button" key={tab} aria-pressed={view === tab} onClick={() => setView(tab)}
              className="min-h-10 flex-1 rounded-md px-1 text-xs font-bold aria-pressed:bg-white aria-pressed:text-[#715497] aria-pressed:shadow-sm sm:text-sm">
              {tab === 'received' ? 'もらったいいね' : 'いいねした写真'}
            </button>
          ))}
        </div>
      )}
      {visible && <LikePhotos key={view} view={view} />}
    </section>
  );
}

function LikePhotos({ view }: { view: LikeView }) {
  const [data, setData] = useState<Gallery | null>();
  const [attempt, setAttempt] = useState(0);
  const [limit, setLimit] = useState(12);
  const weekly = view === 'weekly';
  useEffect(() => {
    const controller = new AbortController();
    const url = weekly ? '/api/likes/weekly' : '/api/likes/mine?view=' + view;
    fetch(url, { signal: controller.signal, ...(weekly ? { credentials: 'omit' } : { cache: 'no-store' }) })
      .then(response => response.ok ? response.json() : null)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setData(null); });
    return () => controller.abort();
  }, [view, weekly, attempt]);

  if (data === undefined) return <p className="mt-3 text-xs" role="status">読み込み中…</p>;
  if (!data) return (
    <p className="mt-3 text-xs">いいねを読み込めませんでした。
      <button type="button" className="p-2 underline" onClick={() => { setData(undefined); setAttempt(attempt + 1); }}>再試行</button>
    </p>
  );
  if (!data.cards.length) return (
    <p className="mt-3 text-sm">
      {view === 'received' ? '公開写真にいいねが届くと、ここに表示されます。' :
        weekly ? 'この7日間はまだいいねがありません。気に入った写真にハートを押してみましょう。' :
        'ポケふたのページでハートを押すと、ここに公開写真が並びます。'}
    </p>
  );
  const horizontal = weekly && data.cards.length < 3;
  return (
    <>
      {!weekly && <p className="mt-3 text-sm">
        {view === 'received' ? <>公開写真にもらったいいね <strong className="text-[#BB4539]">{data.total}件</strong> · 最近届いた順</> :
          <>いいねした公開写真 <strong>{data.total}件</strong> · 新しい順</>}
      </p>}
      <ul className={`mt-3 grid gap-3 ${horizontal ? 'sm:grid-cols-2' : 'grid-cols-3 sm:grid-cols-6'}`}>
        {data.cards.slice(0, limit).map(card => (
          <li key={card.photoId} className="min-w-0">
            <Link href={manholePhotoHref(card.manholeId, card.photoId)} prefetch={false}
              className={horizontal ? 'flex items-center gap-4' : 'block'}>
              <img src={`/api/photo/${card.photoId}?size=small`} alt="" loading="lazy" width={160} height={160}
                className={`aspect-square rounded-lg bg-[#EFE4CC] object-cover ${horizontal ? 'w-24 shrink-0' : 'w-full'}`} />
              <div className="mt-1 min-w-0 text-xs">
                <p className="truncate font-bold">{card.place}</p>
                {view !== 'sent' && <span className="inline-flex items-center gap-1 font-bold text-[#BB4539]">
                  <Heart className="h-3 w-3 fill-current" /><span className="sr-only">いいね</span>{card.count}件
                </span>}
                {!weekly && <p className="text-[11px]">{formatDateJaJst(card.date)}</p>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {limit < data.cards.length && (
        <button className="mt-3 w-full rounded-lg border p-2 text-sm font-bold" type="button" onClick={() => setLimit(limit + 12)}>もっと見る</button>
      )}
    </>
  );
}
