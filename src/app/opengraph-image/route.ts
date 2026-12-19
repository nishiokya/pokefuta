import { SITE_NAME } from '@/lib/constants';
import { OGP_CONTENT_TYPE, renderOgpFallback } from '@/lib/pokefuta-ogp-template';

// 旧サイト共通の OG 画像。2026-11-24 から OGP_IMAGE_URL は静的な public/ogp/site-card-*.jpg を指す
// （tools/build-site-ogp.js）。すでに SNS に配られた旧 URL のために残している。
// 以前は edge の ImageResponse で、Google Fonts を実行時に取りに行っていたが、本番では
// 500 を返し続けていた（2026-10-17 確認）。他のカードと同じく nodejs で、同梱フォントと
// テンプレートから描く（next.config.js の outputFileTracingIncludes に載せること）。
export const runtime = 'nodejs';

export async function GET() {
  const card = await renderOgpFallback({
    title: SITE_NAME,
    subtitle: '旅先で見つけたポケふたを記録しよう',
  });
  return new Response(card as unknown as BodyInit, {
    headers: {
      'Content-Type': OGP_CONTENT_TYPE,
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
}
