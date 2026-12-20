import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { getOgpFontPath, getOgpSiteCardPath } from '@/lib/pokefuta-ogp-template';
import { OGP_IMAGE_URL } from '@/lib/constants';
import { loadPublicSharedPhoto } from '@/lib/shared-photo';
import { deriveSmallKey, storage } from '@/lib/storage';
import { sniffImageFormat } from '@/lib/image-sniff';
import { loadPublicYearRecap } from '@/lib/public-year-recap';
import YearRecapCard from './YearRecapCard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function getPhotoUri(photoId: string): Promise<string | null> {
  try {
    // 画像の取得時点でも公開状態を確認する。
    const photo = await loadPublicSharedPhoto(photoId);
    if (!photo) return null;
    const keys = [deriveSmallKey(photo.storage_key), photo.storage_key].filter((key): key is string => Boolean(key));
    for (const key of keys) {
      try {
        const { url } = await storage.getSignedUrl(key, 60);
        const response = await fetch(url, { signal: AbortSignal.timeout(2500) });
        if (!response.ok) continue;
        const input = Buffer.from(await response.arrayBuffer());
        if (!sniffImageFormat(input)) continue;
        const jpeg = await sharp(input).rotate().resize(216, 216, { fit: 'cover' }).jpeg({ quality: 80 }).toBuffer();
        return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
      } catch {
        // 小さい画像が取れない場合は原本を試す
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function GET(_request: Request, { params }: { params: { userId: string } }) {
  try {
    const recap = await loadPublicYearRecap(params.userId);
    if (!recap) return new Response(null, { status: 404 });
    const [font, ...photoResults] = await Promise.all([
      readFile(getOgpFontPath()),
      ...recap.photoIds.map(getPhotoUri),
    ]);
    const photos = photoResults.filter((photo): photo is string => Boolean(photo));
    const image = new ImageResponse(
      <YearRecapCard recap={recap} photos={photos} />,
      {
        width: 1200,
        height: 630,
        fonts: [{ name: 'NotoSansCJK', data: new Uint8Array(font).buffer, weight: 700 }],
      },
    );
    return new Response(await image.arrayBuffer(), {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': photos.length === recap.photoIds.length ? 'public, max-age=300, s-maxage=300' : 'no-store' },
    });
  } catch (error) {
    console.error('[OGP] year recap render failed:', error);
    // 一時障害でもクローラーに画像を返す。個人の情報を推測したカードは作らない。
    const cacheControl = 'public, max-age=60';
    try {
      const fallback = await readFile(getOgpSiteCardPath());
      return new Response(new Uint8Array(fallback), {
        headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': cacheControl },
      });
    } catch (fallbackError) {
      console.error('[OGP] year recap fallback unavailable:', fallbackError);
      return new Response(null, {
        status: 302,
        headers: { Location: OGP_IMAGE_URL, 'Cache-Control': cacheControl },
      });
    }
  }
}
