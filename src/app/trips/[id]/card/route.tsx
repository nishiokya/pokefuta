import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { getOgpFontPath } from '@/lib/pokefuta-ogp-template';
import { deriveSmallKey, storage } from '@/lib/storage';
import { loadTrip } from '@/lib/public-trip';
import TripCard from './TripCard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function thumbnail(original: string, side: number) {
  for (const key of [deriveSmallKey(original), original]) {
    if (!key) continue;
    try {
      const { url } = await storage.getSignedUrl(key, 60);
      const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
      if (!response.ok) continue;
      const jpeg = await sharp(Buffer.from(await response.arrayBuffer()))
        .rotate().resize(side, side, { fit: 'cover' }).jpeg({ quality: 86 }).toBuffer();
      return 'data:image/jpeg;base64,' + jpeg.toString('base64');
    } catch { /* 縮小版が読めない場合は原本を試す */ }
  }
  throw new Error('写真の読み込みに失敗しました');
}

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const headers = { 'Cache-Control': 'private, no-store' };
  try {
    const trip = await loadTrip(params.id);
    if (!trip) return new Response(null, { status: 404, headers });
    const portrait = new URL(request.url).searchParams.get('format') === 'portrait';
    const width = portrait ? 1080 : 1200;
    const height = portrait ? 1350 : 630;
    const font = await readFile(getOgpFontPath());
    const photos: string[] = [];
    const side = Math.ceil((portrait ? 880 : 544) / Math.ceil(Math.sqrt(trip.photos.length)));
    for (let i = 0; i < trip.photos.length; i += 3) {
      photos.push(...await Promise.all(trip.photos.slice(i, i + 3).map(p => thumbnail(p.storage_key, side))));
    }
    const image = new ImageResponse(
      <TripCard title={trip.title} stats={trip.stats} date={trip.date} photos={photos} portrait={portrait} />,
      { width, height, fonts: [{ name: 'Noto', data: new Uint8Array(font).buffer, weight: 700 }] },
    );
    return new Response(await image.arrayBuffer(), { headers: { ...headers, 'Content-Type': 'image/png' } });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
