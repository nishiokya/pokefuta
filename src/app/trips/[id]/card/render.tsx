import { journalPhotoSide } from '@/lib/trip-style';
import { dirname, join } from 'node:path';
import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import { readTripImage } from '@/lib/trip-thumbnail';
import sharp from 'sharp';
import { getOgpFontPath } from '@/lib/pokefuta-ogp-template';
import { deriveSmallKey, storage } from '@/lib/storage';
import type { loadTrip } from '@/lib/public-trip';
import TripCard from './TripCard';

async function thumbnail(original: string, side: number, signal: AbortSignal) {
  for (const key of [deriveSmallKey(original), original]) {
    signal.throwIfAborted();
    if (!key) continue;
    try {
      const { url } = await storage.getSignedUrl(key, 60);
      const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(3500)]) });
      const jpeg = await sharp(await readTripImage(response), { limitInputPixels: 50_000_000 })
        .timeout({ seconds: 3 }).rotate().resize(side, side, { fit: 'cover' }).jpeg({ quality: 86 }).toBuffer();
      return 'data:image/jpeg;base64,' + jpeg.toString('base64');
    } catch { /* 縮小版が読めない場合は原本を試す */ }
  }
  throw new Error('写真の読み込みに失敗しました');
}

export async function renderTripCard(trip: NonNullable<Awaited<ReturnType<typeof loadTrip>>>, portrait: boolean) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  const headers = { 'Cache-Control': 'private, no-store' };
  try {
    const width = portrait ? 1080 : 1200;
    const height = portrait ? 1350 : 630;
    const font = await readFile(getOgpFontPath());
    const items = trip.template === 'archive' ? trip.photos : trip.photos.slice(0, 3);
    const photos: string[] = [];
    const side = trip.template === 'archive'
      ? Math.ceil((portrait ? 960 : 640) / Math.ceil(Math.sqrt(items.length))) : 680;
    for (let i = 0; i < items.length; i += 3) {
      photos.push(...await Promise.all(items.slice(i, i + 3).map((p, offset) => {
        const size = trip.template === 'journal' ? journalPhotoSide(portrait, items.length, i + offset) : side;
        return thumbnail(p.storage_key, size, controller.signal);
      })));
    }
    controller.signal.throwIfAborted();
    const labels = items.map((p, i) => {
      const town = p.manhole?.municipality || p.manhole?.prefecture || 'ポケふた';
      const names = p.manhole?.pokemons?.join('・');
      if (trip.template !== 'archive') return names || town;
      const repeated = items.slice(0, i).some(other => other.manhole_id === p.manhole_id);
      return repeated || !names ? town : names;
    });
    const face = trip.template === 'diary' ? 'patrickhand' : 'dmserifdisplay';
    const display = await readFile(join(dirname(getOgpFontPath()), face + '.ttf'));
    const image = new ImageResponse(
      <TripCard {...trip} photos={photos} labels={labels} portrait={portrait} />,
      { width, height, fonts: [
        { name: 'Noto', data: new Uint8Array(font).buffer, weight: 700 },
        { name: trip.template === 'diary' ? 'Hand' : 'Serif', data: new Uint8Array(display).buffer, weight: 400 },
      ] },
    );
    return new Response(await image.arrayBuffer(), { headers: { ...headers, 'Content-Type': 'image/png' } });
  } catch {
    console.error('[trip-card] render failed');
    return new Response(null, { status: 503, headers });
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}
