// 来訪を生まないのに robots.txt の禁止を守らないクローラーへ返す、何も読まない 403。
// next.config.js の rewrites が、UA を見てここへ差し替える（対象と理由はそちらに書く）。
//
// CloudFront のキャッシュキーに UA は入らない。同じ URL を開いた人に 403 が渡らないよう、
// 必ず no-store で返す。
export const dynamic = 'force-dynamic';

export function GET() {
  return new Response('Forbidden', {
    status: 403,
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
}
