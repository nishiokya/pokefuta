'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Eye, EyeOff } from 'lucide-react';
import LandscapePhotoBadge from './LandscapePhotoBadge';
import PosterRegularBadge from '@/components/PosterRegularBadge';
import { manholePhotoHref } from '@/lib/manhole-photo-link';

const ROUND = '"M PLUS Rounded 1c", system-ui, sans-serif';
const NUM = '"Outfit", "M PLUS Rounded 1c", system-ui, sans-serif';

const TINTS = [
  { bg: '#fdeae2', color: '#bf5640' },
  { bg: '#ece9fb', color: '#6a5fc4' },
  { bg: '#e2f2e9', color: '#1f9d63' },
];

export interface VisitPhotoCardProps {
  manholeId: number;
  /** 渡すと、詳細ページをこの写真が先頭の状態で開く */
  photoId?: string | null;
  thumbnailUrl?: string | null;
  isLandscape?: boolean;
  title: string;
  date: string;
  posterName?: string | null;
  /** 称号を引く投稿者の公開ID。渡したときだけ名前の横に称号が出る */
  posterPublicId?: string | null;
  tags: string[];
  /** 自分の記録の公開状態。onToggleVisibility と併せて渡したときだけバッジが出る。 */
  isPublic?: boolean;
  /** 未指定ならバッジを描画しない（他ページからの利用に影響を出さないため）。 */
  onToggleVisibility?: () => void;
  isVisibilitySaving?: boolean;
  /**
   * 写真の右上に重ねる短いラベル（/nearby の距離など）。
   * 公開トグルと同じ位置なので、**トグルを渡すページでは使わない**。
   */
  cornerLabel?: ReactNode;
  /** 自分がこの蓋に行ったか（/nearby）。渡したときだけ左上にバッジが出る */
  visitStatus?: 'visited' | 'unvisited';
}

export default function VisitPhotoCard({
  manholeId,
  photoId,
  thumbnailUrl,
  isLandscape,
  title,
  date,
  posterName,
  posterPublicId,
  tags,
  isPublic,
  onToggleVisibility,
  isVisibilitySaving = false,
  cornerLabel,
  visitStatus,
}: VisitPhotoCardProps) {
  const visiblePosterName = posterName?.trim();
  const isPrivate = isPublic === false;
  // isPublic を渡さないまま描画すると、実際の公開状態と無関係に「公開中」と
  // 表示してしまう。両方揃っているときだけバッジを出す。
  const showVisibilityToggle = typeof isPublic === 'boolean' && Boolean(onToggleVisibility);

  return (
    // カード全体が Link なのでボタンを入れ子にできない。relative なラッパを噛ませ、
    // トグルは Link の兄弟として absolute で重ねる。
    <div style={{ position: 'relative' }}>
      {showVisibilityToggle && (
        <button
          type="button"
          onClick={onToggleVisibility}
          disabled={isVisibilitySaving}
          aria-pressed={!isPrivate}
          aria-label={isPrivate ? 'この記録を公開する' : 'この記録を非公開にする'}
          style={{
            position: 'absolute',
            top: 8,
            right: 8,
            zIndex: 2,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            padding: '4px 8px',
            borderRadius: 999,
            border: 'none',
            cursor: isVisibilitySaving ? 'default' : 'pointer',
            opacity: isVisibilitySaving ? 0.5 : 1,
            fontFamily: ROUND,
            fontWeight: 700,
            fontSize: 10,
            background: isPrivate ? '#f3e8dc' : '#e2f2e9',
            color: isPrivate ? '#9a5c2a' : '#1f9d63',
            boxShadow: '0 1px 3px rgba(30,22,10,.25)',
          }}
        >
          {isPrivate ? <EyeOff size={11} strokeWidth={2.4} /> : <Eye size={11} strokeWidth={2.4} />}
          {isPrivate ? '非公開' : '公開中'}
        </button>
      )}
      <Link href={manholePhotoHref(manholeId, photoId)} style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
      <div
        style={{
          background: '#fffdf7',
          border: '1px solid #e9dfc7',
          borderRadius: 14,
          overflow: 'hidden',
          boxShadow: '0 1px 2px rgba(72,55,20,.05), 0 3px 8px rgba(72,55,20,.05)',
        }}
      >
        <div style={{ position: 'relative', height: 150 }}>
          {thumbnailUrl ? (
            <img
              src={thumbnailUrl}
              alt={title}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              loading="lazy"
            />
          ) : (
            <div
              style={{
                width: '100%',
                height: '100%',
                background: 'repeating-linear-gradient(45deg,#cdbf9f 0 10px,#c2b390 10px 20px)',
              }}
            />
          )}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(to top, rgba(30,22,10,.62) 0%, rgba(30,22,10,0) 46%)',
            }}
          />
          {cornerLabel && (
            <span
              style={{
                position: 'absolute',
                top: 8,
                right: 8,
                padding: '3px 8px',
                borderRadius: 999,
                background: 'rgba(255,253,247,.94)',
                color: '#2c2a26',
                fontFamily: NUM,
                fontWeight: 800,
                fontSize: 11,
                lineHeight: 1.4,
                boxShadow: '0 1px 3px rgba(30,22,10,.25)',
              }}
            >
              {cornerLabel}
            </span>
          )}
          <div style={{ position: 'absolute', left: 8, top: 8, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
            {visitStatus && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  padding: '3px 8px',
                  borderRadius: 999,
                  fontFamily: ROUND,
                  fontWeight: 800,
                  fontSize: 10,
                  lineHeight: 1.4,
                  boxShadow: '0 1px 3px rgba(30,22,10,.25)',
                  background: visitStatus === 'visited' ? '#e2f2e9' : '#bf5640',
                  // 薄緑の地に #1f9d63 だとコントラストが 2.99:1 で足りない（10px の文字は 4.5:1 以上が要る）
                  color: visitStatus === 'visited' ? '#166534' : '#fff',
                }}
              >
                {visitStatus === 'visited' ? '✓ 訪問済み' : '未訪問'}
              </span>
            )}
            <LandscapePhotoBadge isLandscape={isLandscape} />
          </div>
          <div style={{ position: 'absolute', left: 12, bottom: 10, right: 12, color: '#fff' }}>
            <div
              style={{
                fontFamily: ROUND,
                fontWeight: 700,
                fontSize: 13,
                lineHeight: 1.3,
                textShadow: '0 1px 3px rgba(0,0,0,.4)',
                overflow: 'hidden',
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
              }}
            >
              {title}
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontFamily: NUM,
                fontSize: 11,
                lineHeight: 1.25,
                opacity: 0.9,
                marginTop: 2,
                minWidth: 0,
              }}
            >
              <span style={{ flexShrink: 0 }}>{date}</span>
              {visiblePosterName && (
                <>
                  <span style={{ flexShrink: 0, opacity: 0.75 }}>/</span>
                  <span
                    style={{
                      minWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {visiblePosterName}
                  </span>
                  <PosterRegularBadge publicUserId={posterPublicId} size="icon" />
                </>
              )}
            </div>
          </div>
        </div>
        {tags.length > 0 && (
          <div style={{ padding: '8px 10px', display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            {tags.slice(0, 2).map((tag, i) => (
              <span
                key={tag}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '3px 7px',
                  borderRadius: 999,
                  background: TINTS[i % 3].bg,
                  color: TINTS[i % 3].color,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  maxWidth: '100%',
                  textOverflow: 'ellipsis',
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
      </Link>
    </div>
  );
}
