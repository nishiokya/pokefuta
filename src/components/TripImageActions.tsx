'use client';

import { useState } from 'react';
import { Copy, Download, Share2 } from 'lucide-react';
import { trackEvent } from '@/lib/analytics/gtag';
import type { TripFormat, TripStyle } from '@/lib/trip-style';

type Props = {
  file: File; url: string; surface: string; template: TripStyle; format: TripFormat;
};

function imageAction(file: File) {
  // 共有先によってはリンクだけが渡るため、ファイル共有にはURL・本文を混ぜない。
  try {
    if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) return 'share';
  } catch { /* ファイルの共有可否を判定できない端末はコピーを試す */ }
  if (typeof navigator.clipboard?.write === 'function' && typeof ClipboardItem !== 'undefined' &&
      (!ClipboardItem.supports || ClipboardItem.supports('image/png'))) return 'copy';
  return null;
}

export default function TripImageActions({ file, url, surface, template, format }: Props) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const action = imageAction(file);
  const params = { surface, trip_template: template, card_format: format };
  async function send() {
    if (!action || busy) return;
    setBusy(true);
    setStatus('');
    try {
      if (action === 'share') {
        await navigator.share({ files: [file] });
      } else {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': file })]);
        setStatus('画像をコピーしました。Xの投稿欄に貼り付けられます。');
      }
      trackEvent('p_trip_card_image', { ...params, method: action });
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        setStatus('画像を保存して、投稿画面から添付してください。');
      }
    } finally {
      setBusy(false);
    }
  }
  return <div>
    <div className="flex flex-wrap gap-2">
      {action && <button type="button" disabled={busy} onClick={send}
        className="flex min-h-11 grow items-center justify-center gap-1 rounded-xl bg-[#246760] px-2 py-3 text-sm font-bold text-white disabled:opacity-60">
        {action === 'share' ? <><Share2 size={16} />画像を共有</> : <><Copy size={16} />画像をコピー</>}
      </button>}
      <a href={url} download={file.name}
        onClick={() => trackEvent('p_trip_card_save', params)}
        className="flex min-h-11 grow items-center justify-center gap-1 rounded-xl border border-[#246760] px-2 py-3 text-sm font-bold text-[#246760]">
        <Download size={16} />画像を保存
      </a>
    </div>
    <p role="status" className="mt-1 text-xs leading-5">{status}</p>
  </div>;
}
