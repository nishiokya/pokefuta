'use client';

import { useState } from 'react';
import { UserRound } from 'lucide-react';
import PosterAvatar from '@/components/users/PosterAvatar';
import { avatarPhotoUrl } from '@/components/users/UserAvatar';

function Glyph() {
  return (
    <span className="flex h-full w-full items-center justify-center rounded-full bg-white">
      <UserRound className="h-1/2 w-1/2 text-[#8A6A1F]" />
    </span>
  );
}

/**
 * 代わりの写真。アイコンと同じ /api/photo/[id]/avatar（蓋に合わせた 112px の正方形）で出す。
 * 縮小版が無い写真はそこが 404 を返す（元画像を落とさない）ので、人のマークに戻す。
 */
function FallbackPhoto({ photoId, size }: { photoId: string; size: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Glyph />;
  return (
    <img
      src={avatarPhotoUrl(photoId)}
      onError={() => setFailed(true)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className="h-full w-full rounded-full bg-[#EFE4CC] object-cover"
    />
  );
}

/**
 * ランキングに出す人のアイコン。本人が /profile で選んだアイコンを先に、
 * 未設定ならその月に新規に数えたふたの写真（get_monthly_first_visits の photo_id）、
 * それも無ければ人のマーク。
 */
export default function RankAvatar({
  publicUserId,
  photoId,
  size,
  className = '',
}: {
  publicUserId: string;
  photoId: string | null | undefined;
  size: number;
  className?: string;
}) {
  return (
    <span
      className={`block shrink-0 overflow-hidden rounded-full bg-gradient-to-br from-fuchsia-300 via-amber-200 to-sky-300 p-[2px] shadow-sm ${className}`}
      style={{ width: size, height: size }}
    >
      <PosterAvatar
        publicUserId={publicUserId}
        size={size}
        className="!h-full !w-full"
        fallback={photoId ? <FallbackPhoto key={photoId} photoId={photoId} size={size} /> : <Glyph />}
      />
    </span>
  );
}
