import React from 'react';
import { RECAP_YEAR } from '@/lib/year-recap';
import { SITE_NAME } from '@/lib/constants';
import type { PublicYearRecap } from '@/lib/public-year-recap';
import { withoutEmoji } from '../../../opengraph-image/StampbookOgpCard';

import { recapMap } from '@/lib/recap-map';

export default function YearRecapCard({ recap, photos }: { recap: PublicYearRecap; photos: string[] }) {
  const visited = new Set(recap.prefectures);
  const name = Array.from(withoutEmoji(recap.displayName) || 'トレーナー').slice(0, 18).join('');
  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', background: '#FFFAEF', color: '#472F25', fontFamily: 'NotoSansCJK', borderTop: '14px solid #C5472B' }}>
      <div style={{ display: 'flex', flexDirection: 'column', padding: '36px 0 0 48px', width: 660 }}>
        <span style={{ fontSize: 26, color: '#A63D24' }}>{name}さんの</span>
        <div style={{ display: 'flex', fontSize: 53 }}>{RECAP_YEAR}年のポケふた旅</div>
        <div style={{ display: 'flex', alignItems: 'center', height: 166, gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', color: '#C5472B' }}>
            <span style={{ fontSize: 138, lineHeight: 1 }}>{recap.manholeCount}</span>
            <span style={{ fontSize: 38 }}>枚</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', fontSize: 30, marginLeft: 18, borderLeft: '3px solid #E6D8C2', paddingLeft: 24 }}>
            <span>{visited.size} 都道府県</span>
            <span>ポケモン {recap.pokemonCount} 種類</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12, marginTop: 18, height: 192, alignItems: 'center' }}>
          {photos.map((photo, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={photo} width={192} height={192} style={{ borderRadius: 20 }} />
          ))}
          {!photos.length && <span style={{ fontSize: 38, color: '#71539D' }}>訪れた場所、ひとつずつ。</span>}
        </div>
        <div style={{ display: 'flex', marginTop: 18, fontSize: 22, color: '#795B46' }}>{SITE_NAME}　/　pokefuta.com</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', width: 540, paddingTop: 32 }}>
        <svg width="520" height="500" viewBox="0 0 504 480">
          {Object.entries(recapMap).map(([pref, d]) => (
            <path key={pref} d={d} fill={visited.has(pref) ? '#7352A5' : '#DED2BF'} stroke="#FFFAEF" strokeWidth="1.4" />
          ))}
          <path d="M18 231 H133 L170 194" fill="none" stroke="#C9B99F" strokeWidth="2" />
        </svg>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 24, justifyContent: 'center', color: '#674594' }}>
          <span style={{ display: 'flex', width: 21, height: 21, borderRadius: 6, background: '#7352A5' }} />訪れた都道府県
        </div>
      </div>
    </div>
  );
}
