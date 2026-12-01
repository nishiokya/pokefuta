/**
 * 自分の訪問一覧（/api/visits?limit=1000 など）を、同じタブで数分だけ使い回す。
 *
 * スタンプ帳（/visits）は開くたびに自分の訪問を写真・AI タグごと最大1000件読む。
 * 2026-11-29 のアクセスログでは1日 約590回あり、その約3分の2は同じ人が5分以内に開き直したものだった
 * （投稿のあと戻る、タブを行き来する）。Supabase の Egress を減らすため、同じ内容を読み直さない。
 *
 * 古い一覧を見せないための決まり:
 * - 自分の訪問・写真を書き換える fetch は ownVisitsWrite() で包む。始まったときと終わったとき
 *   （失敗・不明を含む）の両方で捨てる。始まりだけだと、書き込みの途中に別のタブが古い一覧を読み、
 *   新しい世代として保存してしまう（PR #524 の Codex レビュー）。
 *   包み忘れは tools/check-own-visits-cache.js（npm run type-check）が落とす
 * - 世代番号を localStorage に置くので、別のタブで書き換えたときも捨てられる
 * - ログイン中の利用者の id ごとに分ける（同じタブで別の人がログインしても混ざらない）
 * - 中身は sessionStorage（タブを閉じれば消える）。保存できない環境では毎回読む
 *
 * 他の人のいいね・コメントの数は最大 TTL_MS だけ遅れて見える。
 */

const DATA_PREFIX = 'pokefuta:own-visits:';
const GENERATION_KEY = 'pokefuta:own-visits-generation';
const TTL_MS = 5 * 60 * 1000;

type Entry = { at: number; generation: string; body: unknown };

function currentGeneration(): string {
  try {
    return window.localStorage.getItem(GENERATION_KEY) ?? '0';
  } catch {
    return '0';
  }
}

/** 自分の訪問・写真を書き換える前に呼ぶ。開いている全タブの使い回しを無効にする */
export function invalidateOwnVisits(): void {
  try {
    window.localStorage.setItem(GENERATION_KEY, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  } catch {
    // localStorage が使えないときは下の sessionStorage の削除だけで、このタブは読み直す
  }
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const key = window.sessionStorage.key(i);
      if (key?.startsWith(DATA_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => window.sessionStorage.removeItem(key));
  } catch {
    // 保存できない環境ではもともと使い回していない
  }
}

/**
 * 自分の訪問・写真を書き換える fetch を包む。`ownVisitsWrite(fetch(url, { method: 'PATCH', ... }))`
 * 呼んだ時点（リクエストを出した直後）と、応答が返った・失敗したあとの両方で使い回しを捨てる。
 */
export async function ownVisitsWrite<T>(request: Promise<T>): Promise<T> {
  invalidateOwnVisits();
  try {
    return await request;
  } finally {
    invalidateOwnVisits();
  }
}

/**
 * url を GET して JSON を返す。同じ利用者・同じ url を TTL_MS 以内に読んでいて、
 * その後に invalidateOwnVisits() が呼ばれていなければ、保存しておいた結果を返す。
 * 応答が ok でない・success でないときは保存しない。通信や JSON の失敗はそのまま投げる。
 */
export async function fetchOwnVisitsJson(
  userId: string,
  url: string
): Promise<{ ok: boolean; body: any }> {
  const key = `${DATA_PREFIX}${userId}:${url}`;
  const generation = currentGeneration();
  try {
    const raw = window.sessionStorage.getItem(key);
    if (raw) {
      const entry = JSON.parse(raw) as Entry;
      if (entry.generation === generation && Date.now() - entry.at < TTL_MS) {
        return { ok: true, body: entry.body };
      }
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // 壊れた値・読めない環境は読み直す
  }

  const response = await fetch(url);
  if (!response.ok) return { ok: false, body: null };
  const body = await response.json();
  if (body?.success) {
    try {
      const entry: Entry = { at: Date.now(), generation, body };
      window.sessionStorage.setItem(key, JSON.stringify(entry));
    } catch {
      // 容量超過などは保存しないだけ
    }
  }
  return { ok: true, body };
}
