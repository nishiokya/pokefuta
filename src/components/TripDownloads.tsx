'use client';

import { trackEvent } from '@/lib/analytics/gtag';
import { tripCardUrl, type TripStyle } from '@/lib/trip-style';

export default function TripDownloads({ path, template }: { path: string; template: TripStyle }) {
  return <div className="my-4 flex flex-wrap justify-center gap-4 text-sm font-bold underline">
    {(['wide', 'portrait'] as const).map(format => (
      <a key={format} href={tripCardUrl(path, format)} download={`pokefuta-${template}-${format}.png`}
        onClick={() => trackEvent('p_trip_card_save', { surface: 'trip_card', trip_template: template, card_format: format })}>
        {format === 'wide' ? '横長' : '縦長'}画像を保存
      </a>
    ))}
  </div>;
}
