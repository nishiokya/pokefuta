import type { ReactNode } from 'react';

// ミドルウェア（src/middleware.ts）を通るページは、ミドルウェアがトークンを更新して
// Set-Cookie を書くことがある。静的ページのままだと Next が
// `s-maxage=31536000` を付け、CloudFront が Set-Cookie ごと共有キャッシュして、
// 次に同じ URL を開いた別人にログイン状態が渡る（2026-11-01 に投稿が別人名義で保存された）。
// 動的にして `private, no-store` で返す。
export const dynamic = 'force-dynamic';

export default function UploadLayout({ children }: { children: ReactNode }) {
  return children;
}
