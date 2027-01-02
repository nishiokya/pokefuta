import type { Metadata } from 'next';
import { pageTitle } from '@/lib/constants';

export const metadata: Metadata = {
  title: { absolute: pageTitle('パスワードの再設定') },
  robots: { index: false, follow: false },
};

export default function ResetPasswordLayout({ children }: { children: React.ReactNode }) {
  return children;
}
