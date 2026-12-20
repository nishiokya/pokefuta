'use client';

import { useEffect, useRef, useState } from 'react';
import ShareButtons from '@/components/ShareButtons';
import { SITE_URL } from '@/lib/constants';
import { trackEvent } from '@/lib/analytics/gtag';

type Props = {
  photoIds: string[];
  surface: 'upload_complete' | 'bulk_upload_complete';
  shareText: string;
  manholeId?: number;
};

export default function UploadPhotoShare({ photoIds, surface, shareText, manholeId }: Props) {
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState('');
  const tracked = useRef(false);
  const id = photoIds[index];
  const ready = !!id && loaded === id;

  useEffect(() => {
    if (!ready || tracked.current) return;
    tracked.current = true;
    trackEvent('p_share_offer', { surface, share_campaign: surface, photo_count: photoIds.length });
  }, [ready, surface, photoIds.length]);

  if (!id) return null;
  const path = '/p/' + encodeURIComponent(id);
  return (
    <section className="mt-5 rounded-xl border border-[#7B63A8]/20 bg-white p-3 text-center text-[#4F3828]">
      <h2 className="text-sm font-bold">この写真を共有する</h2>
      <div className="my-3 flex items-center justify-center gap-2">
        {photoIds.length > 1 && (
          <button type="button" aria-label="前の写真" className="h-11 w-11 text-2xl"
            onClick={() => setIndex((index + photoIds.length - 1) % photoIds.length)}>‹</button>
        )}
        <a href={path} aria-label="公開写真のページを見る">
          <img key={id} src={`/api/photo/${encodeURIComponent(id)}?size=small`}
            alt="共有する公開写真" className="h-32 w-32 rounded-lg object-contain"
            onLoad={() => setLoaded(id)} onError={() => setLoaded('error')} />
        </a>
        {photoIds.length > 1 && (
          <button type="button" aria-label="次の写真" className="h-11 w-11 text-2xl"
            onClick={() => setIndex((index + 1) % photoIds.length)}>›</button>
        )}
      </div>
      {photoIds.length > 1 && <p className="mb-2 text-xs" aria-live="polite">公開写真 {index + 1} / {photoIds.length} 枚目</p>}
      {ready ? (
        <ShareButtons shareText={shareText} shareUrl={SITE_URL + path} campaign={surface}
          analyticsParams={{ surface, manhole_id: manholeId }} />
      ) : <p className="text-xs">{loaded === 'error' ? '写真を表示できませんでした' : '写真を読み込んでいます…'}</p>}
    </section>
  );
}
