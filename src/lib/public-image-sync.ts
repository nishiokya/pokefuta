/**
 * 公開写真の縮小版を公開バケット（img.pokefuta.com の u/）へ置く・消す処理。
 *
 * 台帳は DB の public_image_copy（20270101130000_public_image_copy.sql）。守る順番は2つだけ:
 * - 置く: 台帳に書く → 置く → まだ公開中か確かめて確定する（違えば撤去待ち）
 * - 消す: バケットから消す → 台帳の行を消す
 * どこで止まっても、置いた物は必ず台帳に残るので次の回が消せる。
 */
export type ImageKind = 'photo' | 'design';
export const PUBLIC_IMAGE_PREFIX = 'u/';
// 非公開化の後もブラウザと CDN に残る時間の上限。消すときに個別の purge はしない
export const PUBLIC_IMAGE_CACHE_CONTROL = 'public, max-age=3600';
const MAX_BYTES = 500 * 1024;
const PAGE = 1000;

export interface PublicImageDeps {
  rpc<T>(name: string, args?: Record<string, unknown>): Promise<T>;
  smallKeyOf(storageKey: string): string | null;
  /** 原本バケットから読む。無ければ null */
  read(key: string): Promise<Buffer | null>;
  put(key: string, body: Buffer): Promise<void>;
  /** 消せたキーだけ返す */
  remove(keys: string[]): Promise<string[]>;
  list(prefix: string, token?: string): Promise<{ keys: string[]; next?: string }>;
  now(): number;
}

export interface SyncOptions {
  /** 複写する種類。空なら掃除だけ */
  kinds: ImageKind[];
  ids?: string[];
  limit: number;
  audit: boolean;
  /** この時間を過ぎたら新しい仕事を始めない。始めた通信の上限は呼び出し側が持つ */
  budgetMs: number;
}

/** 縮小版として出してよい中身か。大きすぎる物・WebP でない物・EXIF 付きは置かない */
export function isPublishableWebp(body: Buffer): boolean {
  if (body.length < 16 || body.length > MAX_BYTES) return false;
  if (body.toString('latin1', 0, 4) !== 'RIFF' || body.toString('latin1', 8, 12) !== 'WEBP') return false;
  for (let at = 12; at + 8 <= body.length; ) {
    const chunk = body.toString('latin1', at, at + 4);
    if (chunk === 'EXIF' || chunk === 'XMP ') return false;
    const size = body.readUInt32LE(at + 4);
    at += 8 + size + (size % 2);
  }
  return true;
}

/** 消せた数と、消そうとして消せなかった数を返す */
async function sweep(deps: PublicImageDeps, deadline: number) {
  let removed = 0;
  let stuck = 0;
  while (deps.now() < deadline) {
    const rows = await deps.rpc<{ key: string }[]>('public_image_doomed', { p_limit: PAGE });
    if (rows.length === 0) break;
    const done = await deps.remove(rows.map(r => r.key));
    const forgotten = done.length > 0 ? await deps.rpc<number>('public_image_forget', { p_keys: done }) : 0;
    removed += forgotten;
    // 消せない・台帳から外せない物が残ったら、同じ物を回し続けずに次の回へ
    stuck = rows.length - forgotten;
    if (stuck > 0) break;
  }
  return { removed, stuck };
}

async function copyOne(deps: PublicImageDeps, row: { key: string; source_key: string }) {
  const small = deps.smallKeyOf(row.source_key);
  const body = small ? await deps.read(small) : null;
  if (!body || !isPublishableWebp(body)) {
    await deps.rpc('public_image_fail', { p_key: row.key });
    return 'skipped' as const;
  }
  // put が失敗・時間切れでも届いている場合がある。台帳は copying のまま残し、期限切れで撤去待ちにする
  await deps.put(row.key, body);
  const ok = await deps.rpc<boolean>('public_image_finalize', { p_key: row.key, p_source_key: row.source_key });
  return ok ? ('copied' as const) : ('withdrawn' as const);
}

async function audit(deps: PublicImageDeps, deadline: number) {
  const inBucket = new Set<string>();
  let orphans = 0;
  let stuck = 0;
  let token: string | undefined;
  // 先に「公開中」を控えてから一覧を取る。逆だと、途中で置かれた物を「無い」と誤る
  const live: string[] = [];
  for (let after = ''; ; ) {
    if (deps.now() >= deadline) return { complete: false, orphans, missing: 0, stuck };
    const rows = await deps.rpc<{ key: string }[]>('public_image_live', { p_after: after, p_limit: PAGE });
    live.push(...rows.map(r => r.key));
    if (rows.length < PAGE) break;
    after = rows[rows.length - 1].key;
  }
  do {
    if (deps.now() >= deadline) return { complete: false, orphans, missing: 0, stuck };
    const page = await deps.list(PUBLIC_IMAGE_PREFIX, token);
    for (const key of page.keys) inBucket.add(key);
    if (page.keys.length > 0) {
      const unknown = await deps.rpc<{ key: string }[]>('public_image_unknown', { p_keys: page.keys });
      if (unknown.length > 0) {
        const done = (await deps.remove(unknown.map(r => r.key))).length;
        orphans += done;
        stuck += unknown.length - done;
      }
    }
    token = page.next;
  } while (token);
  const gone = live.filter(key => !inBucket.has(key));
  let missing = 0;
  for (let i = 0; i < gone.length; i += PAGE) {
    if (deps.now() >= deadline) return { complete: false, orphans, missing, stuck };
    missing += await deps.rpc<number>('public_image_doom_missing', { p_keys: gone.slice(i, i + PAGE) });
  }
  return { complete: true, orphans, missing, stuck };
}

export async function syncPublicImages(deps: PublicImageDeps, options: SyncOptions) {
  const deadline = deps.now() + options.budgetMs;
  const result = { removed: 0, expired: 0, invalid: 0, copied: 0, skipped: 0, withdrawn: 0, errors: 0 };

  // 消すほうが先。複写の失敗や時間切れに巻き込まない
  const [checked] = await deps.rpc<{ expired: number; invalid: number }[]>('public_image_doom_invalid');
  result.expired = checked?.expired ?? 0;
  result.invalid = checked?.invalid ?? 0;
  const clean = async () => {
    const { removed, stuck } = await sweep(deps, deadline);
    result.removed += removed;
    result.errors += stuck;
  };
  await clean();

  const audited = options.audit ? await audit(deps, deadline) : null;
  result.errors += audited?.stuck ?? 0;

  for (const kind of options.kinds) {
    let left = options.limit;
    let failed = false;
    while (left > 0 && deps.now() < deadline) {
      const rows = await deps.rpc<{ key: string; source_key: string }[]>('public_image_claim', {
        p_kind: kind, p_limit: Math.min(left, 8), p_ids: options.ids ?? null,
      });
      if (rows.length === 0) break;
      left -= rows.length;
      for (const r of await Promise.allSettled(rows.map(row => copyOne(deps, row)))) {
        if (r.status === 'fulfilled') result[r.value] += 1;
        else {
          result.errors += 1;
          failed = true;
          console.error('public image copy failed:', r.reason instanceof Error ? r.reason.message : r.reason);
        }
      }
      if (failed) break;
    }
  }
  if (result.withdrawn > 0) await clean();

  const [status] = await deps.rpc<Record<string, number>[]>('public_image_status');
  return { ...result, audit: audited, status };
}
