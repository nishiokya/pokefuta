'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { trackEvent } from '@/lib/analytics/gtag';

type Props = { ownerId: string; xUrl: string | null; image: string; day: string };

export default function TripActions({ ownerId, xUrl, image, day }: Props) {
  const [own, setOwn] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/user/profile', { cache: 'no-store', signal: controller.signal })
      .then(res => res.ok ? res.json() : null)
      .then(data => setOwn(data?.profile?.publicUserId === ownerId))
      .catch(() => {});
    return () => controller.abort();
  }, [ownerId]);

  return (
    <section className="my-5 space-y-4 text-center">
      {own && <a className="block underline" download={`pokefuta-${day}.png`} href={image}
        onClick={() => trackEvent('p_trip_card_save', { surface: 'trip_day' })}>画像を保存する</a>}
      {xUrl && <a className="block font-bold underline" href={xUrl} target="_blank" rel="noopener noreferrer"
        onClick={() => trackEvent('p_x_profile_click', { surface: 'trip_day' })}>投稿者のXを見る</a>}
      {own && !xUrl && (
        <Link href="/profile#x-profile" prefetch={false} className="block rounded-xl bg-[#F6EEDC] p-4 text-sm"
          onClick={() => trackEvent('p_x_profile_prompt', { surface: 'trip_day' })}>
          旅カードと公開スタンプ帳にXのリンクを載せて、ポケふた仲間とつながろう。
          <span className="mt-2 block font-bold underline">Xのユーザー名を登録する（任意）</span>
        </Link>
      )}
      <Link prefetch={false} className="block rounded-xl bg-[#684893] p-3 font-bold text-white" href="/visits/trip"
        onClick={() => trackEvent('p_trip_diary_click', { surface: 'trip_day' })}>
        {own ? '別の日の旅カードを作る' : '自分の旅カードを作る'}
      </Link>
    </section>
  );
}
