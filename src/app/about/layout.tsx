import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SITE_NAME, SITE_URL } from '@/lib/constants';

const DESCRIPTION =
  'pokefuta.com は、全国のポケふたを調べる「ポケふた図鑑」と、写真・訪問記録を残す「ポケふた写真館」をつないだ、ファンによる個人運営の非公式サービスです。';

// page.tsx はクライアントコンポーネントで metadata を書けないため、ここで付ける。
// これが無いと、サーバーが返す HTML のタイトル・説明がサイト共通のままになる。
export const metadata: Metadata = {
  title: `このサイトについて | ${SITE_NAME}`,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/about` },
  robots: { index: true, follow: true },
};

// 写真館・図鑑・開発ブログ・X が同じ運営者のものだと検索エンジンに伝える。
// sameAs は page.tsx の「運営情報」「フィードバック」に出しているリンクとそろえる。
const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'AboutPage',
      '@id': `${SITE_URL}/about`,
      url: `${SITE_URL}/about`,
      name: `このサイトについて | ${SITE_NAME}`,
      description: DESCRIPTION,
      isPartOf: { '@id': `${SITE_URL}/#website` },
      about: { '@id': `${SITE_URL}/#website` },
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      url: `${SITE_URL}/`,
      name: SITE_NAME,
      alternateName: 'pokefuta.com',
      inLanguage: 'ja',
      publisher: { '@id': `${SITE_URL}/#operator` },
    },
    {
      '@type': 'Person',
      '@id': `${SITE_URL}/#operator`,
      name: 'nishiokya',
      url: `${SITE_URL}/about`,
      sameAs: [
        'https://x.com/pokemonmanhole',
        'https://github.com/nishiokya',
        'https://mookie.hatenablog.com/',
        'https://zenn.dev/nishiokya',
        'https://dev.to/nishiokya',
      ],
    },
  ],
};

export default function AboutLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        // 固定の値だけだが、ほかのページとそろえて < をエスケープする
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      {children}
    </>
  );
}
