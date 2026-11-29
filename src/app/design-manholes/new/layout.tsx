import type { ReactNode } from 'react';

// src/app/upload/layout.tsx と同じ理由。ミドルウェアが Set-Cookie を書きうるページを
// 静的（s-maxage=31536000）にしておくと、CloudFront が別人にセッションを配る。
export const dynamic = 'force-dynamic';

export default function NewDesignManholeLayout({ children }: { children: ReactNode }) {
  return children;
}
