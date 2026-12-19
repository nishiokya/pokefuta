import React from 'react';
import { RECAP_YEAR } from '@/lib/year-recap';
import { SITE_NAME } from '@/lib/constants';
import type { PublicYearRecap } from '@/lib/public-year-recap';
import { withoutEmoji } from '../../../opengraph-image/StampbookOgpCard';

// 都道府県を位置関係に合わせて並べたタイル地図。訪問地域をひと目で見られる。
const prefectureTiles = [
  ['', '', '', '', '', '', '', '', '', '北海道'],
  ['', '', '', '', '', '', '', '', '', '青森県'],
  ['', '', '', '', '', '', '', '', '秋田県', '岩手県'],
  ['', '', '', '', '', '', '', '', '山形県', '宮城県'],
  ['', '', '', '', '', '', '', '新潟県', '', '福島県'],
  ['', '', '島根県', '鳥取県', '兵庫県', '京都府', '石川県', '富山県', '群馬県', '栃木県', '茨城県'],
  ['長崎県', '佐賀県', '福岡県', '山口県', '広島県', '岡山県', '福井県', '岐阜県', '長野県', '埼玉県', '千葉県'],
  ['', '熊本県', '大分県', '', '愛媛県', '香川県', '大阪府', '滋賀県', '愛知県', '山梨県', '東京都'],
  ['', '鹿児島県', '宮崎県', '', '高知県', '徳島県', '和歌山県', '奈良県', '三重県', '静岡県', '神奈川県'],
  ['沖縄県'],
];

export default function YearRecapCard({ recap, photos }: { recap: PublicYearRecap; photos: string[] }) {
  const visited = new Set(recap.prefectures);
  const stats = [
    { value: recap.manholeCount, label: 'ポケふた', unit: '枚' },
    { value: visited.size, label: '都道府県', unit: '' },
    { value: recap.pokemonCount, label: 'ポケモン', unit: '種類' },
  ];

  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', background: '#F6EEDC', padding: 32, color: '#4F3828', fontFamily: 'NotoSansCJK' }}>
      <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: '#FFFCF4', border: '2px solid #D7C5A9', borderRadius: 20, padding: '26px 32px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 23, color: '#BF5640' }}>{SITE_NAME}</span>
          <span style={{ fontSize: 22 }}>公開訪問記録</span>
        </div>
        <div style={{ display: 'flex', fontSize: 48, marginTop: 10, color: '#4F3828' }}>{RECAP_YEAR}年のポケふた旅</div>
        <div style={{ display: 'flex', fontSize: 23, marginTop: 3 }}>{Array.from(withoutEmoji(recap.displayName) || 'トレーナー').slice(0, 30).join('')}さん</div>
        <div style={{ display: 'flex', flex: 1, alignItems: 'center', marginTop: 12, gap: 24 }}>
          <div style={{ display: 'flex', flexDirection: 'column', width: 602, gap: 20 }}>
            <div style={{ display: 'flex', gap: 12 }}>
              {stats.map(({ value, label, unit }) => (
                <div key={label} style={{ display: 'flex', flexDirection: 'column', flex: 1, background: '#F2E9D7', borderRadius: 14, padding: '12px 16px' }}>
                  <span style={{ fontSize: 20 }}>{label}</span>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, color: '#BF5640' }}>
                    <span style={{ fontSize: 50 }}>{value}</span><span style={{ fontSize: 20 }}>{unit}</span>
                  </div>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 12, height: 190, alignItems: 'center' }}>
              {photos.map((photo, index) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={index} src={photo} width={190} height={190} style={{ borderRadius: 10 }} />
              ))}
              {photos.length === 0 && <div style={{ display: 'flex', fontSize: 25, color: '#7B63A8' }}>旅の思い出を、写真で記録。</div>}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, width: 424 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 19, marginBottom: 6 }}>
              <span style={{ display: 'flex', width: 15, height: 15, background: '#7B63A8', borderRadius: 4 }} />訪れた都道府県
            </div>
            {prefectureTiles.map((row, rowIndex) => (
              <div key={rowIndex} style={{ display: 'flex', gap: 3, height: 29 }}>
                {row.map((prefecture, columnIndex) => (
                  <div key={columnIndex} style={{ display: 'flex', width: 35, height: 29, background: !prefecture ? 'transparent' : visited.has(prefecture) ? '#7B63A8' : '#E4DBCC', color: visited.has(prefecture) ? '#FFFFFF' : '#6A4D36', fontSize: prefecture === '北海道' ? 10 : 12, alignItems: 'center', justifyContent: 'center', borderRadius: 4 }}>
                    {prefecture === '北海道' ? prefecture : prefecture.slice(0, 2)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', fontSize: 17, justifyContent: 'flex-end', color: '#7B63A8' }}>pokefuta.com</div>
      </div>
    </div>
  );
}
