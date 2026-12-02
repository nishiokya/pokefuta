import { OGP_CONTENT_TYPE, renderDesignManholeOgpTemplate, renderOgpFallback } from '@/lib/pokefuta-ogp-template';
import { ogpCacheKey, readOgpObject, writeOgpObject } from '@/lib/ogp-r2-cache';
import { loadDesignManholeForOgp } from '@/lib/design-manhole-ogp';

export const runtime = 'nodejs';
// hidden 化した投稿のOGPが Data Cache 経由で配信され続けないようにする
export const fetchCache = 'force-no-store';

function buildFallback(): Promise<Buffer> {
  return renderOgpFallback({
    title: 'みんなのデザインマンホール',
    subtitle: 'ご当地デザインマンホールをみんなで集めよう',
  });
}

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const designManhole = await loadDesignManholeForOgp(params.id, { includeSignedUrl: true });

  if (!designManhole?.signed_url) {
    return new Response(await buildFallback() as unknown as BodyInit, {
      headers: { 'Content-Type': OGP_CONTENT_TYPE, 'Cache-Control': 'public, max-age=300' },
    });
  }

  const successHeaders = {
    'Content-Type': OGP_CONTENT_TYPE,
    // hidden 化した投稿の写真がCDNに残り続けないよう短めにする（モデレーション優先）
    'Cache-Control': 'public, max-age=300, stale-while-revalidate=900',
  };
  // 公開中かどうかは上の読み込みで毎回確かめ、そのあとで R2 の描画済みカードを使う
  // （hidden 化すると上で弾かれ、R2 のオブジェクトは読まれない）
  const cacheKey = ogpCacheKey('design-manhole', designManhole.id, [
    designManhole.storage_key,
    designManhole.title,
    designManhole.submitter_name,
  ]);
  const cached = cacheKey ? await readOgpObject(cacheKey) : null;
  if (cached) {
    return new Response(cached as unknown as BodyInit, { headers: { ...successHeaders, 'X-OGP-Cache': 'r2-hit' } });
  }

  try {
    const imageResponse = await fetch(designManhole.signed_url);
    if (!imageResponse.ok) throw new Error(`Photo fetch failed: ${imageResponse.status}`);

    const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());

    const card = await renderDesignManholeOgpTemplate({
      photoBuffer: imageBuffer,
      title: designManhole.title || 'デザインマンホール',
      submitterName: designManhole.submitter_name,
    });

    if (cacheKey) await writeOgpObject(cacheKey, card);
    return new Response(card as unknown as BodyInit, { headers: { ...successHeaders, 'X-OGP-Cache': 'miss' } });
  } catch (error) {
    console.error('Failed to render design manhole OGP:', error);
    return new Response(await buildFallback() as unknown as BodyInit, {
      headers: { 'Content-Type': OGP_CONTENT_TYPE, 'Cache-Control': 'public, max-age=300' },
    });
  }
}
