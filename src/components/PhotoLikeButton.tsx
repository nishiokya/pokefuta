'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Heart } from 'lucide-react';
import { loadVisitLikeState } from '@/lib/visit-likes';

export default function PhotoLikeButton({
  visitId,
  isLoggedIn,
  loginHref,
  variant = 'default',
  initialCount,
}: {
  visitId: string;
  isLoggedIn: boolean;
  loginHref: string;
  variant?: 'default' | 'gallery' | 'inline' | 'ranking' | 'feed';
  initialCount?: number;
}) {
  const router = useRouter();
  const [likes, setLikes] = useState(initialCount ?? 0);
  const [userLiked, setUserLiked] = useState(false);
  const [loading, setLoading] = useState(isLoggedIn || initialCount === undefined);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // 公開一覧の件数を再利用する。本人が押したかどうかは共有キャッシュから取らない。
    if (!isLoggedIn && initialCount !== undefined) {
      setLikes(initialCount);
      setUserLiked(false);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    // 写真ごとに取ると1枚で Supabase へ数本出るので、同じ描画の間の写真はまとめて1回で取る
    loadVisitLikeState(visitId)
      .then((state) => {
        // 取れなくても写真自体は壊さない（0 のまま見せる）
        if (!active || !state) return;
        setLikes(state.likes);
        setUserLiked(state.userLiked);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [visitId, isLoggedIn, initialCount]);

  useEffect(() => {
    const syncLikeState = (event: Event) => {
      const detail = (event as CustomEvent<{ visitId: string; likes: number; userLiked: boolean }>).detail;
      if (detail?.visitId !== visitId) return;
      setLikes(detail.likes);
      setUserLiked(detail.userLiked);
    };
    window.addEventListener('pokefuta:photo-like', syncLikeState);
    return () => window.removeEventListener('pokefuta:photo-like', syncLikeState);
  }, [visitId]);

  const broadcastLikeState = (nextLikes: number, nextUserLiked: boolean) => {
    window.dispatchEvent(new CustomEvent('pokefuta:photo-like', {
      detail: { visitId, likes: nextLikes, userLiked: nextUserLiked },
    }));
  };

  const toggleLike = async () => {
    if (!isLoggedIn) {
      router.push(loginHref);
      return;
    }
    if (loading || saving) return;

    const previousLiked = userLiked;
    const previousLikes = likes;
    const nextLiked = !previousLiked;
    const nextLikes = Math.max(0, previousLikes + (nextLiked ? 1 : -1));
    setUserLiked(nextLiked);
    setLikes(nextLikes);
    broadcastLikeState(nextLikes, nextLiked);
    setSaving(true);

    try {
      const response = await fetch(`/api/visits/${visitId}/like`, {
        method: previousLiked ? 'DELETE' : 'POST',
      });
      if (response.status === 401) {
        setUserLiked(previousLiked);
        setLikes(previousLikes);
        broadcastLikeState(previousLikes, previousLiked);
        router.push(loginHref);
        return;
      }
      if (!response.ok) throw new Error('like toggle failed');
    } catch {
      setUserLiked(previousLiked);
      setLikes(previousLikes);
      broadcastLikeState(previousLikes, previousLiked);
    } finally {
      setSaving(false);
    }
  };

  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        void toggleLike();
      }}
      disabled={saving || (isLoggedIn && loading)}
      aria-pressed={userLiked}
      aria-label={`${userLiked ? 'いいねを取り消す' : 'いいねする'}${variant === 'ranking' ? '' : `（${likes}件）`}`}
      className={`inline-flex shrink-0 items-center justify-center gap-1 rounded-full border font-bold backdrop-blur-sm transition-colors disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#FFB347] ${
        variant === 'ranking' ? 'h-10 w-10 shadow-sm' :
        variant === 'feed' || variant === 'inline' ? 'min-h-10 min-w-10 px-2 text-xs shadow-sm' :
        variant === 'gallery' ? 'min-h-8 min-w-8 px-2 py-1 text-[10px] shadow-sm' : 'min-h-8 px-2.5 py-1 text-[11px]'
      } ${
        userLiked ? 'border-[#f4a6a6] bg-white/95 text-[#c94b4b]' :
        variant === 'inline' || variant === 'ranking' || variant === 'feed'
          ? 'border-[#F1C9C4] bg-white/95 text-[#B5483C] hover:bg-[#FFF1F1]'
          : 'border-white/40 bg-black/45 text-white hover:bg-black/60'
      }`}
    >
      <Heart aria-hidden="true" className={`${variant === 'default' ? 'h-3.5 w-3.5' : variant === 'gallery' ? 'h-4 w-4' : 'h-5 w-5'} ${userLiked ? 'fill-current' : ''}`} strokeWidth={2.3} />
      {variant !== 'ranking' && <span>{loading && initialCount === undefined ? '–' : likes}</span>}
    </button>
  );
}
