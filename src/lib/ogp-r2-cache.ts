import { createHash } from 'node:crypto';
import { sniffImageFormat } from '@/lib/image-sniff';
import { storage } from '@/lib/storage';

// 写真入りの OGP（ポケふた詳細・写真ページ・デザインマンホール）を R2 に置いて使い回す。
// 公開スタンプ帳（#493）と同じ考え方:
// - 冷えた生成は写真の取得と sharp の合成で約2秒かかる。ボットが全ページの OGP を順に取ると、
//   1日に数百〜千回この生成が走っていた（2026-11 のアクセスログ）
// - CloudFront はエッジごと・デプロイごとに冷えるが、R2 ならどこからでも同じものを返せる
// プライバシー: キーは「いま公開されている入力」から作る。写真が非公開になる・差し替わると
// 呼び出し側が別の写真（または写真なし）を選ぶので別キーになり、古いオブジェクトは配られない。
// オブジェクトはバケット内で非公開（署名 URL 経由でのみ読む）。
// 残り方: 古いキー・削除された写真のカードは配られないが、このコードは消さない（キーを列挙できない）。
// 片付けは R2 バケットのライフサイクル（`ogp/manhole/`・`ogp/photo/`・`ogp/design-manhole/` を数日で自動削除）に任せる。
// 24時間を過ぎたものは読まれないので、2日以上で消せば配信には影響しない。
// `ogp/` 全体にはかけない: 公開スタンプ帳の `ogp/users/` は版で使い回すので、消すと作り直しが増える。

// カードの見た目を変えたら上げる。古い版のオブジェクトは読まれなくなる
const OGP_TEMPLATE_VERSION = '2';
const OGP_OBJECT_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const R2_READ_TIMEOUT_MS = 2000;
const R2_WRITE_TIMEOUT_MS = 1500;
// キーに入れていない入力（写真の向きの差し替えなど）のずれを1日で解消する
const OGP_R2_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** `ogp/<kind>/<id>/<入力の要約>.jpg`。id はパス区切りを含まない英数字とハイフンだけ */
export function ogpCacheKey(kind: string, id: string | number, inputs: Array<string | number | null | undefined>): string | null {
  const safeId = String(id);
  if (!/^[A-Za-z0-9-]+$/.test(safeId) || !/^[a-z-]+$/.test(kind)) return null;
  const digest = createHash('sha256')
    .update(JSON.stringify([OGP_TEMPLATE_VERSION, ...inputs.map((value) => value ?? null)]))
    .digest('hex')
    .slice(0, 24);
  return `ogp/${kind}/${safeId}/${digest}.jpg`;
}

export async function readOgpObject(key: string): Promise<Buffer | null> {
  try {
    const signed = await storage.getSignedUrl(key, 60);
    const response = await fetch(signed.url, { signal: AbortSignal.timeout(R2_READ_TIMEOUT_MS) });
    if (!response.ok) return null;
    const body = await response.arrayBuffer();
    if (sniffImageFormat(body) !== 'jpeg') return null;
    const modified = Date.parse(response.headers.get('last-modified') ?? '');
    if (!Number.isFinite(modified) || Date.now() - modified > OGP_R2_MAX_AGE_MS) return null;
    return Buffer.from(body);
  } catch {
    return null;
  }
}

/**
 * 保存の失敗・遅れは描画済みの応答を止めない。
 *
 * 呼び出し側は保存を待ってから応答する（Lambda は応答後の処理を続ける保証が無いため、
 * 投げっぱなしにはしない）。R2 が遅いと描画済みの JPEG まで返せなくなるので、
 * 待つのは R2_WRITE_TIMEOUT_MS まで。期限を過ぎたら送信を中断し（abort）、保存を諦めて応答を返す
 * （次のアクセスでもう一度生成して保存する）。中断しないと、送信が応答の後も・次の呼び出しの間も
 * 続き、ソケットと JPEG を抱えたまま溜まる。
 */
export async function writeOgpObject(
  key: string,
  jpeg: Buffer,
  timeoutMs: number = R2_WRITE_TIMEOUT_MS,
  put: typeof storage.put = storage.put.bind(storage),
): Promise<'done' | 'failed' | 'timeout'> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve('timeout');
    }, timeoutMs);
  });
  const write = Promise.resolve()
    .then(() => put(key, jpeg, {
      contentType: 'image/jpeg',
      cacheControl: OGP_OBJECT_CACHE_CONTROL,
      signal: controller.signal,
    }))
    .then(() => 'done' as const)
    .catch((error) => {
      console.error('[OGP] R2 write failed:', error);
      return 'failed' as const;
    });
  try {
    const result = await Promise.race([write, timedOut]);
    if (result === 'timeout') console.error(`[OGP] R2 write timed out after ${timeoutMs}ms:`, key);
    return result;
  } finally {
    clearTimeout(timer);
  }
}
