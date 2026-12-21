'use client';

import { useState } from 'react';
import TripComposer, { type TripChoice } from './TripComposer';
import UploadPhotoShare from './UploadPhotoShare';
import TripCardPicker from './visits/TripCardPicker';

// 完了画面では今回の公開分だけを自動で使う。過去の同日分は本人が選んだ時だけ開く。
export default function UploadTrip({ choices, surface, shareText }: {
  choices: TripChoice[];
  surface: 'upload_complete' | 'bulk_upload_complete';
  shareText: string;
}) {
  const [more, setMore] = useState(false);
  if (!choices.length) return null;
  const days = [...new Set(choices.map(c => c.day).filter((d): d is string => !!d))].sort().reverse();
  return (
    <div className="my-4 min-w-0 text-left">
      <TripComposer choices={choices} surface={surface} />
      <button type="button" className="mt-1 min-h-11 w-full text-center text-sm font-bold text-[#6A4D36] underline"
        aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? 'ほかの共有方法を閉じる' : days.length ? '写真単体・日別カードで共有' : '写真単体で共有'}
      </button>
      {more && <>
        <UploadPhotoShare photoIds={choices.map(c => c.id)} shareText={shareText} surface={surface}
          manholeId={choices.length === 1 ? choices[0].lid : undefined} />
        <TripCardPicker days={days} surface={surface} />
      </>}
    </div>
  );
}
