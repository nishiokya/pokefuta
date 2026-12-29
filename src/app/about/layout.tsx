import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SITE_NAME, SITE_URL } from '@/lib/constants';

// page.tsx はクライアントコンポーネントで metadata を書けないため、ここで付ける。
// これが無いと、サーバーが返す HTML のタイトル・説明がサイト共通のままになる。
export const metadata: Metadata = {
  title: `このサイトについて | ${SITE_NAME}`,
  description:
    'pokefuta.com は、全国のポケふたを調べる「ポケふた図鑑」と、写真・訪問記録を残す「ポケふた写真館」をつないだ、ファンによる個人運営の非公式サービスです。',
  alternates: { canonical: `${SITE_URL}/about` },
  robots: { index: true, follow: true },
};

export default function AboutLayout({ children }: { children: ReactNode }) {
  return children;
}
