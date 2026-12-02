import { NextRequest } from 'next/server';
import { SITE_NAME } from '@/lib/constants';
import { OGP_CONTENT_TYPE, renderOgpFallback, renderPokefutaOgpTemplate } from '@/lib/pokefuta-ogp-template';
import { ogpCacheKey, readOgpObject, writeOgpObject } from '@/lib/ogp-r2-cache';
import {
  getSortedTitles,
  loadPublicSharedPhoto,
} from '@/lib/shared-photo';

export const runtime = 'nodejs';

async function fallbackImage() {
  return renderOgpFallback({
    title: SITE_NAME,
    subtitle: '旅先で見つけたポケふたを記録しよう',
  });
}

export async function GET(
  _request: NextRequest,
  { params }: { params: { photoId: string } }
) {
  const photo = await loadPublicSharedPhoto(params.photoId, { includeSignedUrl: true });

  if (!photo) {
    return new Response(await fallbackImage() as unknown as BodyInit, {
      headers: {
        'Content-Type': OGP_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300',
      },
    });
  }

  const pokemonText = photo.manhole.pokemons.length > 0
    ? photo.manhole.pokemons.join('・')
    : 'ポケふた写真';
  const topTitle = getSortedTitles(photo.manhole.titles)[0];
  const successHeaders = {
    'Content-Type': OGP_CONTENT_TYPE,
    'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
  };
  // 公開中かどうかは上の読み込みで毎回確かめ（非公開なら代替画像）、そのあとで R2 の描画済みカードを使う
  const cacheKey = ogpCacheKey('photo', photo.id, [
    photo.storage_key,
    photo.manhole.prefecture,
    photo.manhole.municipality,
    pokemonText,
    topTitle?.label,
  ]);
  const cached = cacheKey ? await readOgpObject(cacheKey) : null;
  if (cached) {
    return new Response(cached as unknown as BodyInit, { headers: { ...successHeaders, 'X-OGP-Cache': 'r2-hit' } });
  }

  try {
    if (!photo.signed_url) throw new Error('Signed URL unavailable');

    const imageResponse = await fetch(photo.signed_url);
    if (!imageResponse.ok) throw new Error(`Photo fetch failed: ${imageResponse.status}`);

    const input = Buffer.from(await imageResponse.arrayBuffer());
    const card = await renderPokefutaOgpTemplate({
      photoBuffer: input,
      prefecture: photo.manhole.prefecture,
      city: photo.manhole.municipality || photo.manhole.prefecture,
      pokemonNames: pokemonText,
      badgeLabel: topTitle?.label,
    });

    if (cacheKey) await writeOgpObject(cacheKey, card);
    return new Response(card as unknown as BodyInit, { headers: { ...successHeaders, 'X-OGP-Cache': 'miss' } });
  } catch (error) {
    console.error('Failed to render shared photo OGP:', error);
    return new Response(await fallbackImage() as unknown as BodyInit, {
      headers: {
        'Content-Type': OGP_CONTENT_TYPE,
        'Cache-Control': 'public, max-age=300',
      },
    });
  }
}
