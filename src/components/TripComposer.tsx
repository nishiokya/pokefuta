'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { initialUploadIds, MAX_TRIP_PHOTOS, uuid } from '@/lib/trip-card';
import TripPreview from './TripPreview';
import { tripShareText, styles, TITLE_LIMIT, suggestedStyle, movePhoto, type TripStyle, type TripFormat } from '@/lib/trip-style';
import ShareButtons from './ShareButtons';
import { SITE_URL } from '@/lib/constants';
import { trackEvent } from '@/lib/analytics/gtag';

export type TripChoice = { id: string; day?: string; place?: string; plush?: boolean; lid?: number };

export default function TripComposer({ choices, surface }: {
  choices: TripChoice[];
  surface: 'upload_complete' | 'bulk_upload_complete' | 'trip_diary';
}) {
  const router = useRouter();
  const upload = surface !== 'trip_diary';
  const [open, setOpen] = useState(upload);
  const [ids, setIds] = useState<string[]>(() => upload ? initialUploadIds(choices) : []);
  const [published, setPublished] = useState<{ body: string; id: string; text: string }>();
  const started = useRef(false);
  useEffect(() => {
    if (upload && !started.current) {
      started.current = true;
      trackEvent('p_trip_card_start', { surface, automatic: true });
    }
  }, [surface, upload]);
  const [dates, setDates] = useState(false);
  const [month, setMonth] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [manual, setManual] = useState<TripStyle | null>(null);
  const [title, setTitle] = useState('');
  const [format, setFormat] = useState<TripFormat>('wide');
  const [active, setActive] = useState('');
  if (!choices.length) return null;
  const months = [...new Set(choices.map(c => c.day?.slice(0, 7)).filter((m): m is string => !!m))].sort().reverse();
  const visible = month && months.includes(month) ? choices.filter(c => c.day?.startsWith(month)) : choices;
  const selected = ids.filter(id => choices.some(c => c.id === id));

  const auto = suggestedStyle(choices.filter(c => selected.includes(c.id)));
  const template = manual ?? auto;
  const body = JSON.stringify({ ids: selected, dates, template, title: title.trim(), format });
  const index = Math.max(0, selected.indexOf(active));
  function move(to: number) {
    setActive(selected[index]);
    setIds(movePhoto(selected, index, to));
  }

  async function create() {
    if (busy || !selected.length) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/trips', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body,
      });
      if (res.status === 401) throw new Error('ログインし直してからお試しください。');
      if (res.status === 403) throw new Error('公開状態が変わりました。ページを更新して写真を選び直してください。');
      if (!res.ok) throw new Error('旅カードを作成できませんでした。時間をおいてお試しください。');
      const { id, title: cardTitle, stats, caption } = await res.json();
      if (!uuid.test(id)) throw new Error('旅カードを開けませんでした。');
      trackEvent('p_trip_card_create', { surface, photo_count: selected.length, trip_template: template, card_format: format });
      if (upload) {
        setPublished({ body, id, text: tripShareText({ title: cardTitle, stats, caption }) });
        setBusy(false);
      } else {
        router.push('/trips/' + id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'もう一度お試しください。');
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-[#246760]/20 bg-[#fffdf6] p-4 text-left text-[#183c39]">
      {upload ? <h2 className="text-base font-bold">今回のポケふた旅</h2> :
      <button type="button" disabled={busy} aria-expanded={open} className="flex w-full items-center justify-between gap-2 text-left"
        onClick={() => {
          if (!open) {
            const latest = choices.reduce((day, c) => c.day && c.day > day ? c.day : day, '');
            const initial = choices.filter(c => c.day === latest);
            setIds((initial.length ? initial : choices).slice(0, MAX_TRIP_PHOTOS).map(c => c.id));
            setManual(null);
            setTitle('');
            setFormat('wide');
            setActive('');
            setDates(false);
            setMonth('');
            setError('');
            trackEvent('p_trip_card_start', { surface });
          }
          setOpen(!open);
        }}>
        <span><b className="block text-base">写真を選んで作る</b>
          <span className="text-xs">公開写真を9枚まで。</span></span>
        <span className="shrink-0 rounded-full bg-[#ffda71] px-3 py-2 text-sm font-bold">{open ? '閉じる' : 'カードを作る'}</span>
      </button>}
      {open && <fieldset disabled={busy} className="mt-4 min-w-0 space-y-3">
        {!!selected.length && <>
          <TripPreview body={body} template={template} format={format} surface={surface} busy={busy}
            immediate={upload} publish={create} count={selected.length}
            shared={published?.body === body && (
              <div className="space-y-2">
                <ShareButtons shareUrl={SITE_URL + '/trips/' + published.id} campaign="trip_card"
                  label="旅ページのリンクを共有" shareText={published.text} analyticsParams={{ surface, trip_template: template, card_format: format }} />
                <a className="block text-center text-sm underline" href={'/trips/' + published.id}>公開した旅ページを見る</a>
              </div>
            )}>
            <div className="flex flex-wrap gap-1">
              {(Object.keys(styles) as TripStyle[]).map(key => (
                <button type="button" key={key} aria-pressed={template === key}
                  className="min-h-11 grow rounded-lg border border-[#246760] px-2 text-xs font-bold aria-pressed:bg-[#246760] aria-pressed:text-white"
                  onClick={() => {
                    setManual(key);
                    trackEvent('p_trip_card_style', { surface, trip_template: key });
                  }}>{styles[key]}</button>
              ))}
            </div>
            {manual && <button type="button" className="text-xs underline" onClick={() => setManual(null)}>自動に戻す（{styles[auto]}）</button>}
            {template !== 'archive' && selected.length > 3 && <p className="text-xs">画像に載るのは先頭3枚です。公開ページには全{selected.length}枚が載ります。</p>}
          </TripPreview>
          {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
        </>}
        <details className="space-y-3">
          <summary className="cursor-pointer rounded-lg bg-[#efe6cf] p-3 text-sm font-bold">
            編集（写真・タイトル・向き）
          </summary>
          <label className="block text-sm font-bold">タイトル（任意・{TITLE_LIMIT}文字まで）
            <input className="mt-1 w-full rounded-lg border border-[#c9bfaa] bg-white p-2 text-base font-normal"
              value={title} placeholder="空欄なら自動で作成" onChange={e => setTitle([...e.target.value].slice(0, TITLE_LIMIT).join(''))} />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {(['wide', 'portrait'] as const).map(f => <button type="button" key={f} aria-pressed={format === f}
              className="min-h-11 rounded-lg border border-[#246760] px-4 text-sm aria-pressed:bg-[#246760] aria-pressed:text-white"
              onClick={() => setFormat(f)}>{f === 'wide' ? '横長' : '縦長'}</button>)}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={dates} onChange={e => setDates(e.target.checked)} />撮影期間を表示</label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b aria-live="polite">{selected.length} / {MAX_TRIP_PHOTOS} 枚を選択</b>
            {months.length > 1 && <select className="rounded border p-2" aria-label="撮影月" value={month} onChange={e => setMonth(e.target.value)}>
              <option value="">すべての月</option>
              {months.map(m => <option key={m}>{m}</option>)}
            </select>}
            <button type="button" className="text-sm underline" onClick={() => setIds([])}>選択を解除</button>
          </div>
          <div className="grid max-h-60 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5">
            {visible.map(c => {
              const order = selected.indexOf(c.id);
              return (
                <button type="button" key={c.id} aria-pressed={order >= 0}
                  disabled={order < 0 && selected.length >= MAX_TRIP_PHOTOS}
                  className="relative min-w-0 rounded-lg text-xs disabled:opacity-40"
                  onClick={() => {
                    setActive(order < 0 ? c.id : '');
                    setIds(order < 0 ? [...selected, c.id] : selected.filter(id => id !== c.id));
                  }}>
                  <img loading="lazy" src={'/api/photo/' + c.id + '?size=small'} alt="旅の写真"
                    className={`aspect-square w-full rounded-lg object-cover ${order >= 0 ? 'border-4 border-[#246760]' : ''}`} />
                  {order >= 0 && <span className="absolute left-1 top-1 rounded-full bg-[#ffda71] px-2 py-1 font-bold">{order + 1}</span>}
                  <span className="block truncate">{c.place}</span>{c.day}
                </button>
              );
            })}
          </div>
          {!!selected.length && (
            <div className="rounded-lg bg-[#efe6cf] p-2">
              <p className="mb-2 text-xs">写真をタップして順番を変更できます。先頭が表紙です。</p>
              <div className="grid grid-cols-4 gap-1 sm:grid-cols-5">
                {selected.map((id, i) => (
                  <button type="button" key={id} aria-label={`${i + 1}枚目を選ぶ`} aria-pressed={index === i}
                    className="relative rounded-md" onClick={() => setActive(id)}>
                    <img alt="" src={'/api/photo/' + id + '?size=small'} className={`aspect-square w-full rounded-md object-cover ${index === i ? 'ring-2 ring-[#246760]' : ''}`} />
                    <span className="absolute bottom-0 left-0 bg-[#183c39] px-1 text-xs text-white">{i === 0 ? '表紙' : i + 1}</span>
                  </button>
                ))}
              </div>
              <div className="mt-1 flex flex-wrap justify-between text-xs font-bold">
                <button type="button" className="min-h-11 px-1 disabled:opacity-40" disabled={!index} onClick={() => move(0)}>表紙に</button>
                <button type="button" className="min-h-11 px-1 disabled:opacity-40" disabled={!index} onClick={() => move(index - 1)}>← 前へ</button>
                <button type="button" className="min-h-11 px-1 disabled:opacity-40" disabled={index === selected.length - 1} onClick={() => move(index + 1)}>後ろへ →</button>
                <button type="button" className="min-h-11 px-1" onClick={() => setIds(selected.filter((_, i) => i !== index))}>外す</button>
              </div>
            </div>
          )}
        </details>
      </fieldset>}
    </section>
  );
}
