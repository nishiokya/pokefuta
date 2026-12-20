'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import TripComposer, { type TripChoice } from '@/components/TripComposer';
import Link from 'next/link';
import { trackEvent } from '@/lib/analytics/gtag';

export default function TripCardPicker({ days, surface, choices }: { days: string[]; surface: string; choices?: TripChoice[] }) {
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const router = useRouter();
  const day = days.includes(selected) ? selected : days[0];
  const composer = choices?.length ? (
    <div className="mt-3">
      <TripComposer choices={choices} surface={surface === 'my_trip' ? 'trip_diary' : 'bulk_upload_complete'} />
    </div>
  ) : null;
  if (!day) return composer;

  async function openCard() {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch('/api/user/profile', { cache: 'no-store' });
      const id = res.ok && (await res.json()).profile?.publicUserId;
      if (!id) return setError(true);
      trackEvent('p_trip_card_open', { surface });
      router.push(`/users/${encodeURIComponent(id)}/trips/${day}`);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="my-4 rounded-2xl border border-[#e9dfc7] bg-[#fffaf0] p-4 text-[#4F3828]">
      <h2 className="font-bold">1日のポケふた巡りを、1枚に</h2>
      <p className="my-2 text-sm">同じ撮影日（日本時間）の公開記録をまとめます。共有前に内容を確認できます。</p>
      {days.length > 1 && (
        <select aria-label="旅カードの撮影日" className="mb-2 w-full rounded-lg border p-2" value={day} onChange={e => setSelected(e.target.value)}>
          {days.map(d => <option key={d}>{d}</option>)}
        </select>
      )}
      <button type="button" disabled={busy} onClick={openCard} className="w-full rounded-xl bg-[#684893] px-3 py-3 font-bold text-white">
        {busy ? '読み込み中…' : day.replaceAll('-', '/') + ' の旅カードを見る'}
      </button>
      {error && <p role="alert">カードを開けませんでした。<Link href="/profile" prefetch={false} className="underline">プロフィールを確認</Link></p>}
      {composer}
    </section>
  );
}
