import { NextRequest } from 'next/server';
import { parseManholeIdParam } from '@/lib/manhole-detail';
import { SITE_NAME } from '@/lib/constants';
import {
  OGP_CONTENT_TYPE,
  renderOgpFallback,
  renderPokefutaNoPhotoTemplate,
  renderPokefutaOgpTemplate,
} from '@/lib/pokefuta-ogp-template';
import { ogpCacheKey, readOgpObject, writeOgpObject } from '@/lib/ogp-r2-cache';
import {
  loadManholeForOgp,
  loadPhotoForOgp,
  loadFirstPublicPhotoForManhole,
} from '@/lib/manhole-ogp';
import { getSortedTitles } from '@/lib/shared-photo';

export const runtime = 'nodejs';

function buildDefaultFallback(): Promise<Buffer> {
  return renderOgpFallback({
    title: SITE_NAME,
    subtitle: '旅先で見つけたポケふたを記録しよう',
  });
}

// 写真がまだ無い蓋。ここが renderOgpFallback だと、タイトルとドメインだけの
// ほぼ白紙のカードが出る（2026-09-06 時点で482枚中22枚が該当、うち5枚は離島）。
// 蓋そのものの情報は持っているので、写真枠を「写真募集中」として見せる。
function buildNoPhotoCard(manhole: {
  prefecture: string;
  municipality?: string | null;
  pokemons: string[];
}): Promise<Buffer> {
  return renderPokefutaNoPhotoTemplate({
    prefecture: manhole.prefecture,
    city: manhole.municipality || manhole.prefecture,
    pokemonNames: manhole.pokemons.slice(0, 3).join('・'),
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  // ページ・単体GET と同じ判定を使う。ここだけ Number() のままだと、
  // `82.0` に対してページは 404 なのに OGP 画像だけ 82 のものが返る。
  const manholeId = parseManholeIdParam(params.id);
  if (manholeId === null) {
    return new Response(await buildDefaultFallback() as unknown as BodyInit, {
      headers: { 'Content-Type': OGP_CONTENT_TYPE, 'Cache-Control': 'public, max-age=300' },
    });
  }

  const manhole = await loadManholeForOgp(manholeId);
  if (!manhole) {
    return new Response(await buildDefaultFallback() as unknown as BodyInit, {
      headers: { 'Content-Type': OGP_CONTENT_TYPE, 'Cache-Control': 'public, max-age=300' },
    });
  }

  const photoIdParam = request.nextUrl.searchParams.get('photo');

  let photo = null;
  if (photoIdParam) {
    photo = await loadPhotoForOgp(photoIdParam, manholeId, { includeSignedUrl: true });
  }
  if (!photo) {
    photo = await loadFirstPublicPhotoForManhole(manholeId, { includeSignedUrl: true });
  }

  if (!photo?.signed_url) {
    const card = await buildNoPhotoCard(manhole);
    return new Response(card as unknown as BodyInit, {
      headers: { 'Content-Type': OGP_CONTENT_TYPE, 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400' },
    });
  }

  const topTitle = getSortedTitles(manhole.titles)[0];
  const city = manhole.municipality || manhole.prefecture;
  const pokemonNames = manhole.pokemons.slice(0, 3).join('・');
  const successHeaders = {
    'Content-Type': OGP_CONTENT_TYPE,
    'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
  };

  // 描いたカードは R2 に置いて使い回す。キーは選ばれた公開写真と、カードに載せる文字だけから作る
  const cacheKey = ogpCacheKey('manhole', manhole.id, [
    photo.id,
    photo.storage_key,
    manhole.prefecture,
    city,
    pokemonNames,
    topTitle?.label,
  ]);
  const cached = cacheKey ? await readOgpObject(cacheKey) : null;
  if (cached) {
    return new Response(cached as unknown as BodyInit, { headers: { ...successHeaders, 'X-OGP-Cache': 'r2-hit' } });
  }

  try {
    const imageResponse = await fetch(photo.signed_url);
    if (!imageResponse.ok) throw new Error(`Photo fetch failed: ${imageResponse.status}`);

    const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());

    const card = await renderPokefutaOgpTemplate({
      photoBuffer: imageBuffer,
      prefecture: manhole.prefecture,
      city,
      pokemonNames,
      badgeLabel: topTitle ? topTitle.label : '',
    });

    if (cacheKey) await writeOgpObject(cacheKey, card);
    return new Response(card as unknown as BodyInit, { headers: { ...successHeaders, 'X-OGP-Cache': 'miss' } });
  } catch (error) {
    console.error('Failed to render manhole OGP:', error);
    const card = await buildNoPhotoCard(manhole);
    return new Response(card as unknown as BodyInit, {
      headers: { 'Content-Type': OGP_CONTENT_TYPE, 'Cache-Control': 'public, max-age=300' },
    });
  }
}
