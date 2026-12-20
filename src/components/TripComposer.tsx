'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { MAX_TRIP_PHOTOS, uuid } from '@/lib/trip-card';
import { trackEvent } from '@/lib/analytics/gtag';

export type TripChoice = { id: string; day?: string; place?: string };

export default function TripComposer({ choices, surface }: {
  choices: TripChoice[];
  surface: 'bulk_upload_complete' | 'trip_diary';
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [dates, setDates] = useState(false);
  const [month, setMonth] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!choices.length) return null;
  const months = [...new Set(choices.map(c => c.day?.slice(0, 7)).filter((m): m is string => !!m))].sort().reverse();
  const visible = month && months.includes(month) ? choices.filter(c => c.day?.startsWith(month)) : choices;
  const selected = ids.filter(id => choices.some(c => c.id === id));

  async function create() {
    if (busy || !selected.length) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/trips', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selected, dates }),
      });
      if (res.status === 401) throw new Error('ログインし直してからお試しください。');
      if (res.status === 403) throw new Error('公開状態が変わりました。ページを更新して写真を選び直してください。');
      if (!res.ok) throw new Error('旅カードを作成できませんでした。時間をおいてお試しください。');
      const { id } = await res.json();
      if (!uuid.test(id)) throw new Error('旅カードを開けませんでした。');
      trackEvent('p_trip_card_create', { surface, photo_count: selected.length });
      router.push('/trips/' + id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'もう一度お試しください。');
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-[#246760]/20 bg-[#fffdf6] p-4 text-left text-[#183c39]">
      <button type="button" disabled={busy} aria-expanded={open} className="flex w-full items-center justify-between gap-2 text-left"
        onClick={() => {
          if (!open) {
            setIds(surface === 'bulk_upload_complete' ? choices.slice(0, MAX_TRIP_PHOTOS).map(c => c.id) : []);
            setDates(false);
            setMonth('');
            setError('');
            trackEvent('p_trip_card_start', { surface });
          }
          setOpen(!open);
        }}>
        <span><b className="block text-base">今回のポケふた旅</b>
          <span className="text-xs">公開写真を選んで、旅の一枚に。</span></span>
        <span className="shrink-0 rounded-full bg-[#ffda71] px-3 py-2 text-sm font-bold">{open ? '閉じる' : 'カードを作る'}</span>
      </button>
      {open && <fieldset disabled={busy} className="mt-4 min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <b aria-live="polite">{selected.length} / {MAX_TRIP_PHOTOS} 枚を選択</b>
          {months.length > 1 && <select className="rounded border p-2" aria-label="撮影月" value={month} onChange={e => setMonth(e.target.value)}>
            <option value="">すべての月</option>
            {months.map(m => <option key={m}>{m}</option>)}
          </select>}
          <button type="button" className="text-sm underline" onClick={() => setIds([])}>選択を解除</button>
        </div>
        <div className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5">
          {visible.map(c => {
            const order = selected.indexOf(c.id);
            return (
              <button type="button" key={c.id} aria-pressed={order >= 0}
                disabled={order < 0 && selected.length >= MAX_TRIP_PHOTOS}
                className="relative min-w-0 rounded-lg text-xs disabled:opacity-40"
                onClick={() => setIds(order < 0 ? [...selected, c.id] : selected.filter(id => id !== c.id))}>
                <img loading="lazy" src={'/api/photo/' + c.id + '?size=small'} alt="旅の写真"
                  className={`aspect-square w-full rounded-lg object-cover ${order >= 0 ? 'border-4 border-[#246760]' : ''}`} />
                {order >= 0 && <span className="absolute left-1 top-1 rounded-full bg-[#ffda71] px-2 py-1 font-bold">{order + 1}</span>}
                <span className="block truncate">{c.place}</span>{c.day}
              </button>
            );
          })}
        </div>
        {!!selected.length && <div className="grid grid-cols-5 gap-1 rounded-lg bg-[#efe6cf] p-2" aria-label="カードに載せる写真">
          {selected.map((id, i) => (
            <button type="button" key={id} aria-label={`${i + 1}枚目を外す`} className="relative"
              onClick={() => setIds(selected.filter(other => other !== id))}>
              <img alt="" src={'/api/photo/' + id + '?size=small'} className="aspect-square w-full rounded-md object-cover" />
              <span aria-hidden="true" className="absolute right-0 top-0 rounded-full bg-black/70 px-1.5 text-white">×</span>
            </button>
          ))}
        </div>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={dates} onChange={e => setDates(e.target.checked)} />撮影期間をカードに表示する</label>
        <p className="text-xs leading-5">選んだ順に写真と設置場所を載せます。リンクを知る人は誰でも閲覧できます。各写真のリンク先には撮影日や投稿者情報が表示されます。写真を1枚でも非公開にすると旅ページも表示されなくなります。保存済みの画像やSNSのプレビューは残る場合があります。</p>
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
        <button type="button" disabled={!selected.length || busy} onClick={create}
          className="w-full rounded-xl bg-[#246760] py-3 font-bold text-white disabled:opacity-50">
          {busy ? '作成中…' : 'この写真で公開リンクを作る'}
        </button>
      </fieldset>}
    </section>
  );
}
