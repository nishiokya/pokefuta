'use client';

import TripImageActions from './TripImageActions';
import { useEffect, useRef, useState } from 'react';
import { trackEvent } from '@/lib/analytics/gtag';
import type { TripFormat, TripStyle } from '@/lib/trip-style';

type Preview = { key: string; url: string; file: File; error?: never } | { key: string; error: string; url?: never };

export default function TripPreview({ body, template, format, surface, busy, publish, children, shared, immediate, count }: {
  body: string; template: TripStyle; format: TripFormat; surface: string; busy: boolean;
  shared: React.ReactNode; immediate: boolean; count: number;
  publish: () => void; children: React.ReactNode;
}) {
  const lastStyle = useRef({ template, format });
  const first = useRef(true);
  const offered = useRef(false);
  const [result, setResult] = useState<Preview>();
  const [retry, setRetry] = useState(0);
  const key = body + ':' + retry;
  const current = result?.key === key ? result : null;
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    const switchStyle = lastStyle.current.template !== template || lastStyle.current.format !== format;
    const timer = setTimeout(async () => {
      first.current = false;
      lastStyle.current = { template, format };
      try {
        const response = await fetch('/api/trips?preview=1', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: controller.signal,
        });
        if (response.status === 401) throw new Error('ログインし直してください。');
        if (response.status === 403) throw new Error('写真の公開状態が変わりました。写真を選び直してください。');
        if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw new Error();
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        const file = new File([blob], 'pokefuta-' + template + '-' + format + '.png', { type: 'image/png' });
        setResult({ key, url, file });
        if (immediate && !offered.current) {
          offered.current = true;
          trackEvent('p_share_offer', { surface, share_campaign: 'trip_card', trip_template: template, photo_count: count });
        }
        trackEvent('p_trip_card_preview', { surface, trip_template: template, card_format: format });
      } catch (e) {
        if (!controller.signal.aborted) setResult({ key, error:
          e instanceof Error && e.message && !(e instanceof TypeError) ? e.message : '画像を作成できませんでした。' });
      }
    }, switchStyle || (immediate && first.current) ? 0 : 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [body, key, surface, template, format, immediate, count]);

  return <>
    <div className="mx-auto flex items-center justify-center bg-[#f4efe5] text-center text-xs"
      style={{ aspectRatio: format === 'wide' ? '1200/630' : '4/5', maxWidth: format === 'wide' ? 600 : 340 }}>
      {current?.url ? <img src={current.url} alt="旅カードの完成プレビュー" className="block w-full" />
        : current?.error ? <div role="alert">{current.error}<button type="button" className="block w-full p-3 underline" onClick={() => setRetry(n => n + 1)}>再試行</button></div>
        : <p role="status">カードを作成中…</p>}
    </div>
    {children}
    {current?.url ? <TripImageActions key={current.url} file={current.file} url={current.url}
      surface={surface} template={template} format={format} /> : <div aria-hidden="true" className="h-12" />}
    {shared || <>
      <button type="button" disabled={!current?.url || busy} onClick={publish}
        className="min-h-11 w-full rounded-xl bg-[#202524] px-3 py-3 text-sm font-bold text-white disabled:opacity-50">
        {busy ? '作成中…' : '公開リンクを作ってX・LINEで共有'}
      </button>
      <p className="text-xs leading-5">画像だけならリンクは作られません。リンクを作ると、タイトル・選んだ{count}枚・設置場所を公開します。SNSへの投稿は自動では行いません。</p>
      <details className="text-xs leading-5">
        <summary className="cursor-pointer underline">公開範囲と非公開に戻したときの注意</summary>
        リンクを知る人は誰でも閲覧できます。写真のページには撮影日・投稿者情報も表示されます。
        1枚でも非公開にすると旅ページは非表示になりますが、画像の配信は最大5分続き、保存済み画像やSNSプレビューは残る場合があります。
      </details>
    </>}
  </>;
}
