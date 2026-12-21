'use client';

import { useState } from 'react';

export default function TripFeedButton({ id, initial }: { id: string; initial: boolean }) {
  const [listed, setListed] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function change() {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch('/api/trips/' + id + '/feed', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listed: !listed }),
      });
      if (!response.ok) throw new Error();
      setListed(!listed);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return <div className="my-4 rounded-xl bg-white/80 p-3 text-center text-sm">
    <p aria-live="polite">{listed ? 'みんなの旅に掲載中です。取り下げても共有リンクは残ります。' :
      '投稿すると、写真と設置場所が誰でも見られる一覧に載ります。'}</p>
    <button type="button" disabled={busy} onClick={change}
      className="mt-2 min-h-11 rounded-xl bg-[#246760] px-5 font-bold text-white disabled:opacity-60">
      {busy ? '更新中…' : listed ? '一覧から取り下げる' : 'みんなの旅に投稿'}
    </button>
    {error && <p role="alert">更新できませんでした。ページを再読み込みしてください。</p>}
  </div>;
}
