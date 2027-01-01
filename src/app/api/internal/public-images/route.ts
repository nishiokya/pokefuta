import { createHash, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { syncPublicImages, type ImageKind } from '@/lib/public-image-sync';
import { createPublicImageStore, PUBLIC_IMAGE_IO_TIMEOUT_MS } from '@/lib/storage/public-images';
import { deriveSmallKey } from '@/lib/storage';

// 公開写真の縮小版を img.pokefuta.com へ置く・消す（src/lib/public-image-sync.ts）。
// 呼ぶのは GitHub Actions の public-images.yml だけ。合言葉が無ければ何も明かさず 404。
// 本文なし = 掃除だけ。複写は kinds で頼まれた種類だけ行う。
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
const digest = (value: string) => createHash('sha256').update(value).digest();
// 10秒を過ぎたら新しい仕事を始めない。始めた複写は 読む・置く・確定 が各5秒までなので、長くても約25秒で返る。
// 途中で打ち切られても、置いた物は台帳に残っていて次の回が片付ける
const BUDGET_MS = 10_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export async function POST(request: Request) {
  const token = process.env.R2_PUBLIC_IMAGES_SYNC_TOKEN;
  const given = request.headers.get('x-sync-token');
  if (!token || token.length < 32 || !given || !timingSafeEqual(digest(given), digest(token))) {
    return reply({ error: 'Not found' }, 404);
  }

  const store = createPublicImageStore();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!store || !url || !serviceKey) return reply({ error: 'Not configured' }, 503);

  const text = await request.text();
  let input: any;
  try {
    input = text ? JSON.parse(text) : {};
  } catch {
    return reply({ error: 'Invalid JSON' }, 400);
  }
  const kinds = input?.kinds ?? [];
  const ids = input?.ids;
  const limit = input?.limit ?? 100;
  if (
    !Array.isArray(kinds) || !kinds.every((k: unknown) => k === 'photo' || k === 'design') ||
    (ids !== undefined && (!Array.isArray(ids) || ids.length > 50 || !ids.every((id: unknown) => typeof id === 'string' && UUID.test(id)))) ||
    !Number.isInteger(limit) || limit < 1 || limit > 200
  ) {
    return reply({ error: 'Invalid input' }, 400);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    // 台帳の読み取りが Next の Data Cache に残ると、消すべき物を見落とす
    global: { fetch: (target, init) => fetch(target, { ...init, cache: 'no-store', signal: AbortSignal.timeout(PUBLIC_IMAGE_IO_TIMEOUT_MS) }) },
  });

  try {
    const result = await syncPublicImages(
      {
        ...store,
        smallKeyOf: deriveSmallKey,
        now: Date.now,
        async rpc(name, args) {
          const { data, error } = await supabase.rpc(name, args);
          if (error) throw new Error(`${name}: ${error.message}`);
          return data as any;
        },
      },
      { kinds: [...new Set(kinds)] as ImageKind[], ids, limit, audit: input?.audit === true, budgetMs: BUDGET_MS }
    );
    return reply(result);
  } catch (error) {
    console.error('public image sync failed:', error instanceof Error ? error.message : error);
    return reply({ error: 'Sync failed' }, 500);
  }
}
