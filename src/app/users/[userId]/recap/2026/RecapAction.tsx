'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RECAP_YEAR } from '@/lib/year-recap';

export default function RecapAction({ ownerId }: { ownerId: string }) {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/user/profile', { cache: 'no-store', signal: controller.signal })
      .then(res => res.ok ? res.json() : null)
      .then(data => setId(data?.profile?.publicUserId || null))
      .catch(() => { /* ゲストと同じくスタンプ帳へ案内する */ });
    return () => controller.abort();
  }, []);

  const own = id === ownerId;
  const href = id && !own ? `/users/${encodeURIComponent(id)}/recap/${RECAP_YEAR}` : '/visits';
  return (
    <section className="mt-6 text-center">
      {!own && <h2 className="font-bold">あなたの{RECAP_YEAR}年のポケふた旅は？</h2>}
      {!id && <p className="mt-2 text-sm">今年撮った写真を公開投稿すると、旅の記録がカードになります。</p>}
      <Link prefetch={false} href={href} className="mt-3 block rounded-lg bg-[#715499] px-4 py-3 font-bold text-white">
        {own ? '自分のスタンプ帳を見る' : '自分の振り返りカードを作る'}
      </Link>
    </section>
  );
}
