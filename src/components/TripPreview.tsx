'use client';

import { useEffect, useState } from 'react';
import { trackEvent } from '@/lib/analytics/gtag';
import type { TripFormat, TripStyle } from '@/lib/trip-style';

type Preview = { key: string; url?: string; error?: string };

export default function TripPreview({ body, template, format, surface, busy, publish, children }: {
  body: string; template: TripStyle; format: TripFormat; surface: string; busy: boolean;
  publish: () => void; children: React.ReactNode;
}) {
  const [result, setResult] = useState<Preview>();
  const [retry, setRetry] = useState(0);
  const key = body + ':' + retry;
  const current = result?.key === key ? result : null;
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    const timer = setTimeout(async () => {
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
        setResult({ key, url });
        trackEvent('p_trip_card_preview', { surface, trip_template: template, card_format: format });
      } catch (e) {
        if (!controller.signal.aborted) setResult({ key, error:
          e instanceof Error && e.message && !(e instanceof TypeError) ? e.message : '画像を作成できませんでした。' });
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [body, key, surface, template, format]);

  return <>
    <div className="mx-auto flex items-center justify-center bg-[#f4efe5] text-center text-xs"
      style={{ aspectRatio: format === 'wide' ? '1200/630' : '4/5', maxWidth: format === 'wide' ? 600 : 340 }}>
      {current?.url ? <img src={current.url} alt="旅カードの完成プレビュー" className="block w-full" />
        : current?.error ? <div role="alert">{current.error}<button type="button" className="block w-full p-3 underline" onClick={() => setRetry(n => n + 1)}>再試行</button></div>
        : <p role="status">カードを作成中…</p>}
    </div>
    {children}
    {current?.url && <a href={current.url} download={`pokefuta-${template}-${format}.png`}
      onClick={() => trackEvent('p_trip_card_save', { surface, trip_template: template, card_format: format })}
      className="block rounded-xl border border-[#246760] py-3 text-center font-bold text-[#246760]">公開せずに画像を保存</a>}
    <p className="text-xs leading-5">公開リンクにはタイトルと選んだ全写真、設置場所が載ります。リンクを知る人は誰でも閲覧できます。各写真のページには撮影日や投稿者情報が表示されます。1枚でも非公開にすると旅ページは表示されなくなります。保存済み画像やSNSのプレビューは残る場合があります。</p>
    <button type="button" disabled={!current?.url || busy} onClick={publish}
      className="w-full rounded-xl bg-[#246760] py-3 font-bold text-white disabled:opacity-50">
      {busy ? '作成中…' : '公開リンクを作って共有へ'}
    </button>
  </>;
}
