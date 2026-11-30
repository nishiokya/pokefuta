import 'server-only';
import { cache } from 'react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabase/client';
import type { Database } from '@/types/database';
import { findEarnedCompletion } from '@/lib/prefecture-earned';
import { loadCachedManholes } from '@/lib/manhole-snapshot';
import { sortCatalog } from '@/lib/manhole-catalog-sort';

export type PublicPrefectureProgress = {
  name: string;
  total: number;
  visited: number;
  remaining: number;
  rate: number;
  /** 現時点で全枚数を訪問済みか */
  complete: boolean;
  /**
   * 過去に一度でも制覇が成立した日。成立後にポケふたが追加されても null に戻さない。
   * 「制覇したのに新設で剥奪される」と自慢の逆になるため、達成は履歴として保持する
   */
  earnedAt: string | null;
  /** 制覇成立時点でのその県の設置枚数。成立後に増えた分は含まない */
  earnedTotal: number;
  /** 制覇が成立した回数。新設で崩れたあと、増えた分まで回ってもう一度そろうと2以上 */
  earnedCount: number;
  manholes: PublicPrefectureManhole[];
};

/**
 * ポケモン図鑑。ポケふたは78%が1枚しか設置されていないため「コンプリート」だと
 * 1枚訪問した瞬間に達成扱いになってしまう。分母を埋める指標ではなく
 * 「何種類に会えたか」という収集数の指標として扱う。
 */
export type PublicPokedex = {
  collected: number;
  total: number;
  rate: number;
  collectedNames: string[];
};

export type PublicPrefectureManhole = {
  id: number;
  title: string;
  prefecture: string;
  municipality: string | null;
  pokemons: string[];
  visited: boolean;
  latestPublicPhotoId: string | null;
};

export type PublicUserPrefectureProgress = {
  userId: string;
  displayName: string;
  prefectures: PublicPrefectureProgress[];
  completedPrefectureCount: number;
  /** ポケふたが1枚以上設置されている都道府県数。47ではない(未設置が5県ある) */
  totalPrefectureCount: number;
  visitedManholeCount: number;
  totalManholeCount: number;
  completionRate: number;
  pokedex: PublicPokedex;
};

type ManholeProgressRow = {
  id: number;
  prefecture: string | null;
  title: string | null;
  municipality: string | null;
  pokemons: string[] | null;
  created_at: string | null;
};

/** public_user_visit_card の行（ビューは平坦なので埋め込みの配列/オブジェクト分岐が要らない） */
export type VisitProgressRow = {
  manhole_id: number | null;
  shot_at: string | null;
  created_at: string | null;
  manhole_prefecture: string | null;
  latest_photo_id: string | null;
  latest_photo_is_landscape: boolean | null;
  latest_photo_created_at: string | null;
};

/**
 * get_public_profile() の返り値。
 *
 * **auth_uid は無い。** 公開ページは公開ID（app_user.id）だけで訪問を引く。
 * 内部認証IDが DB の外へ出ない形にするのがこの関数の存在理由なので、
 * ここに auth_uid を足したくなったら設計が戻っている。
 */
export type PublicProfileRow = {
  display_name: string | null;
  bio?: string | null;
  x_url?: string | null;
  instagram_url?: string | null;
  // get_public_profile() が募集スイッチで出し分ける。OFF なら NULL で返る
  pokemon_go_friend_code?: string | null;
  pokemon_go_friend_note?: string | null;
};

export const FALLBACK_DISPLAY_NAME = 'トレーナー';
/**
 * 進捗の取得に失敗したときだけ使う表示用フォールバック。
 * ポケふたは47都道府県のうち42県にしか設置されていない(群馬・山梨・広島・熊本・大分が0枚)
 */
export const FALLBACK_INSTALLED_PREFECTURE_COUNT = 42;
const UNKNOWN_PREFECTURE = '都道府県未設定';
/**
 * カタログ初回投入とみなす時間幅。最古の created_at からこの範囲内に作られた行は
 * 「元から設置されていた」扱いにする。実データの次バッチは26日後なので誤って
 * 巻き込むことはない
 */
const CATALOG_BASELINE_WINDOW_MS = 24 * 60 * 60 * 1000;
/**
 * マンホールカタログの再検証間隔。全ユーザー共通で、月単位でしか増えない。
 * 訪問・プロフィールはここに載せない（利用者が取り下げられるものはキャッシュしない）。
 */
export const PUBLIC_CATALOG_REVALIDATE_SECONDS = 60;

const toRate = (visited: number, total: number) => (total > 0 ? (visited / total) * 100 : 0);

const getVisitSortTime = (visit: Pick<VisitProgressRow, 'shot_at' | 'created_at'>) =>
  new Date(visit.shot_at || visit.created_at || 0).getTime();

export function createPublicReadClient(): SupabaseClient<Database> | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !anonKey) return null;

  return createClient<Database>(supabaseUrl, anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export function getProgressClient(): SupabaseClient<Database> | null {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const hasUsableServiceRoleKey =
    serviceRoleKey.length > 100 && !serviceRoleKey.toLowerCase().includes('placeholder');

  return hasUsableServiceRoleKey ? supabaseAdmin : createPublicReadClient();
}

/**
 * 公開ページ用のクライアントを、鮮度の要件ごとに分けて作る。
 *
 * **service_role を使わない。** 公開ページが読むのは公開プロフィールRPCと
 * 公開訪問ビューとマンホールカタログだけで、いずれも anon に GRANT してある。
 * `getProgressClient()` のように「service_role が無ければ anon へ黙って落ちる」形は
 * 新経路へ持ち込まない。落ちた先で挙動が変わると、開発環境で見えていたものが
 * 本番で違う、という切り分け不能な差になる。
 *
 * キャッシュを用途で分ける理由:
 * `dynamic = 'force-dynamic'` はページを毎回レンダリングするだけで、
 * **その中の fetch は Next.js の Data Cache に載ったままになる**。
 * `.next/cache/fetch-cache` はビルドやプロセス再起動をまたいで残るので、
 * 募集スイッチを OFF にしてもトレーナーコードが描画され続けた（実測）。
 * かといってページ単位で `fetchCache = 'force-no-store'` にすると、
 * 500件の訪問取得もカタログも巻き添えで毎回DB直撃になる。
 */
function createCachedPublicClient(
  cacheInit: (init?: RequestInit) => RequestInit
): SupabaseClient<Database> | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !anonKey) return null;

  return createClient<Database>(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: (input, init) => fetch(input as RequestInfo, cacheInit(init as RequestInit)),
    },
  });
}

/**
 * 利用者が取り下げられるもの用。**常に取り直す。**
 *
 * プロフィール（トレーナーコード・一言・SNS）と、公開訪問ビューの両方がこれ。
 * 訪問を非公開に戻すのは「もう見せたくない」という操作なので、
 * その訪問の comment・写真ID・日時が数十秒でも出続けてはいけない。
 * 公開訪問が1件増えるのが遅れて見えるのとは、間違えたときの意味が違う。
 */
export function getPublicLiveClient(): SupabaseClient<Database> | null {
  return createCachedPublicClient((init) => ({ ...init, cache: 'no-store' }));
}

/**
 * マンホールカタログ専用。全ユーザーで共有でき、月単位でしか増えない。
 * **ここに利用者が取り下げられるデータを載せないこと。**
 */
export function getPublicCatalogClient(): SupabaseClient<Database> | null {
  return createCachedPublicClient((init) => ({
    ...init,
    next: { revalidate: PUBLIC_CATALOG_REVALIDATE_SECONDS },
  }));
}

/**
 * 蓋のカタログ（全件）。図鑑のスナップショット（data.pokefuta.com、日次）から作り、
 * 取れなかったときだけ Supabase から読む。
 *
 * 以前は毎回 Supabase から全件（約93KB）を読んでいて、Amplify では Data Cache が当たらず
 * 1日 約1,300回 = Egress の2番目に大きな塊だった（2026-11-23 の edge_logs で確認）。
 * スナップショットと DB は 496枚すべてで id・title・prefecture・pokemons・created_at が一致する
 * （municipality だけ図鑑が直した1枚がある）。
 */
async function loadManholeCatalog(
  catalogClient: SupabaseClient<Database>
): Promise<ManholeProgressRow[]> {
  const snapshot = await loadCachedManholes({ timeoutMs: 1500 });
  if (snapshot && snapshot.length > 0) {
    return sortCatalog(
      snapshot.map((m) => ({
        id: m.id,
        title: m.title ?? null,
        prefecture: m.prefecture ?? null,
        municipality: m.municipality ?? null,
        pokemons: Array.isArray(m.pokemons) ? m.pokemons : null,
        created_at: typeof m.created_at === 'string' ? m.created_at : null,
      }))
    );
  }

  const { data, error } = await catalogClient
    .from('manhole')
    .select('id, title, prefecture, municipality, pokemons, created_at')
    .order('prefecture', { ascending: true })
    .order('municipality', { ascending: true })
    .order('id', { ascending: true });
  if (error) {
    throw new Error(error.message);
  }
  return (data || []) as ManholeProgressRow[];
}

async function loadVisitProgressRows(
  liveClient: SupabaseClient<Database>,
  userId: string,
  onlyPrefecture?: string
): Promise<VisitProgressRow[]> {
  let visitsQuery = liveClient
    .from('public_user_visit_card')
    .select(
      'manhole_id, shot_at, created_at, manhole_prefecture,' +
      ' latest_photo_id, latest_photo_created_at, latest_photo_is_landscape'
    )
    .eq('public_user_id', userId)
    .not('manhole_id', 'is', null);
  if (onlyPrefecture !== undefined) {
    // 県別のページ・OGP はその県しか見せないので、全県の訪問を読まない。
    // 県ごとの集計は訪問の manhole_prefecture で分けているので、その県の数字は全件で読んだときと同じ
    visitsQuery = visitsQuery.eq('manhole_prefecture', onlyPrefecture);
  }
  const { data, error } = await visitsQuery;
  if (error) {
    throw new Error(error.message);
  }
  return (data || []) as unknown as VisitProgressRow[];
}

/**
 * onlyPrefecture を渡すと、訪問カードをその県（`manhole_prefecture`）だけに絞って読む。
 * そのときの戻り値は**その県の数字だけが正しい**（ほかの県の visited・制覇数・図鑑の数は数えていない）。
 * 外へは loadPublicUserPrefectureBadge 経由でその県だけを渡す。
 */
async function loadPublicUserPrefectureProgressImpl(
  userId: string,
  onlyPrefecture?: string,
  prefetchedVisits?: VisitProgressRow[]
): Promise<PublicUserPrefectureProgress | null> {
  // プロフィールと訪問は常に取り直し、カタログだけキャッシュに載せる
  const liveClient = getPublicLiveClient();
  const catalogClient = getPublicCatalogClient();

  if (!liveClient || !catalogClient) {
    throw new Error('Supabase client is not configured');
  }

  const trimmedUserId = userId.trim();
  if (!trimmedUserId) return null;

  const [profileResult, manholeRows] = await Promise.all([
    liveClient.rpc('get_public_profile' as never, { p_user_id: trimmedUserId } as never),
    loadManholeCatalog(catalogClient),
  ]);

  if (profileResult.error) {
    throw new Error(profileResult.error.message);
  }

  const appUserRow = (profileResult.data as PublicProfileRow[] | null)?.[0] ?? null;
  if (!appUserRow) {
    return null;
  }
  const totalIdsByPrefecture = new Map<string, Set<number>>();
  const manholesByPrefecture = new Map<string, ManholeProgressRow[]>();
  const pokemonsByManhole = new Map<number, string[]>();
  const allPokemonNames = new Set<string>();

  manholeRows.forEach((manhole) => {
    const prefecture = manhole.prefecture || UNKNOWN_PREFECTURE;
    const ids = totalIdsByPrefecture.get(prefecture) || new Set<number>();
    ids.add(manhole.id);
    totalIdsByPrefecture.set(prefecture, ids);
    const list = manholesByPrefecture.get(prefecture) || [];
    list.push(manhole);
    manholesByPrefecture.set(prefecture, list);

    const pokemons = (Array.isArray(manhole.pokemons) ? manhole.pokemons : [])
      .map((name) => name?.trim())
      .filter((name): name is string => Boolean(name));
    pokemonsByManhole.set(manhole.id, pokemons);
    pokemons.forEach((name) => allPokemonNames.add(name));
  });

  // 分母は47ではなく「ポケふたが1枚以上ある都道府県数」。
  // 未設置県(群馬・山梨・広島・熊本・大分)を含めると誰も100%に到達できない
  const totalPrefectureCount = Array.from(totalIdsByPrefecture.keys()).filter(
    (name) => name !== UNKNOWN_PREFECTURE
  ).length;
  const totalPokemonCount = allPokemonNames.size;
  // カタログ初回投入バッチの終端。ここまでに作られた行は「元から存在した」扱いにする。
  // 最古の1点だけを見ると、投入処理が行ごとに時刻を振っていた場合に
  // 最古の1行以外が全て「後から追加」と誤判定されるため、幅を持たせて丸ごと包む。
  // 実データでは初回422件が同一タイムスタンプで、次のバッチは26日後なので十分に分離できる
  const catalogBaselineCutoff =
    manholeRows.reduce((min, manhole) => {
      const time = new Date(manhole.created_at || 0).getTime();
      if (Number.isNaN(time) || time <= 0) return min;
      return time < min ? time : min;
    }, Number.POSITIVE_INFINITY) + CATALOG_BASELINE_WINDOW_MS;

  const displayName = appUserRow.display_name || FALLBACK_DISPLAY_NAME;

  // 公開IDで直接引く。auth_uid は使わない（ビューの内側で結合に使われるだけ）。
  // 最新写真が要るのでカード用ビュー。集計だけなら base を使うこと。
  // 非公開に戻した訪問が残らないよう live 側で取る（キャッシュしない）。
  const visits = prefetchedVisits
    // 呼び出し元が同じビューを全件読んでいるときはそれを使う（公開スタンプ帳で同じ訪問を2回読んでいた）。
    // 呼び出し元も live 側で読んだ行なので、非公開に戻した訪問が残らないことは変わらない
    ? prefetchedVisits.filter((visit) => visit.manhole_id !== null)
    : await loadVisitProgressRows(liveClient, trimmedUserId, onlyPrefecture);

  // 県で絞ったときは、その県の訪問が0件でも「0枚訪問」の県として返す（下の集計に進む）
  if (onlyPrefecture === undefined && visits.length === 0) {
    return {
      userId: trimmedUserId,
      displayName,
      prefectures: [],
      completedPrefectureCount: 0,
      totalPrefectureCount,
      visitedManholeCount: 0,
      totalManholeCount: manholeRows.length,
      completionRate: 0,
      pokedex: { collected: 0, total: totalPokemonCount, rate: 0, collectedNames: [] },
    };
  }

  const visitedIdsByPrefecture = new Map<string, Set<number>>();
  const latestPublicPhotoIdByManhole = new Map<number, { photoId: string; sortTime: number }>();
  // 制覇日の算出用: そのマンホールを「初めて」訪れた時刻
  const firstVisitTimeByManhole = new Map<number, number>();

  visits.forEach((visit) => {
    if (typeof visit.manhole_id !== 'number') return;
    const prefecture = visit.manhole_prefecture || UNKNOWN_PREFECTURE;
    const ids = visitedIdsByPrefecture.get(prefecture) || new Set<number>();
    ids.add(visit.manhole_id);
    visitedIdsByPrefecture.set(prefecture, ids);

    const visitTime = getVisitSortTime(visit);
    if (visitTime > 0) {
      const currentFirst = firstVisitTimeByManhole.get(visit.manhole_id);
      if (currentFirst === undefined || visitTime < currentFirst) {
        firstVisitTimeByManhole.set(visit.manhole_id, visitTime);
      }
    }

    // ビューが visit ごとに最新1枚を返すので、ここでは訪問間で新しい方を採る。
    // 比較は max(訪問日時, 写真日時)。同じマンホールを複数回訪れた人で、
    // 古い訪問に後から足した写真が代表になることがあるため、写真の時刻も見る。
    if (visit.latest_photo_id && !visit.latest_photo_is_landscape) {
      const sortTime = Math.max(
        getVisitSortTime(visit),
        new Date(visit.latest_photo_created_at || 0).getTime()
      );
      const current = latestPublicPhotoIdByManhole.get(visit.manhole_id);
      if (!current || sortTime > current.sortTime) {
        latestPublicPhotoIdByManhole.set(visit.manhole_id, {
          photoId: visit.latest_photo_id,
          sortTime,
        });
      }
    }
  });

  const prefectures = Array.from(totalIdsByPrefecture.entries())
    .map(([name, totalIds]) => {
      const visitedSet = visitedIdsByPrefecture.get(name);
      let visited = 0;
      if (visitedSet) {
        for (const id of visitedSet) {
          if (totalIds.has(id)) visited++;
        }
      }
      const total = totalIds.size;
      const rate = toRate(visited, total);
      const complete = total > 0 && visited >= total;

      const { earnedAt, earnedTotal, earnedCount } = findEarnedCompletion(
        manholesByPrefecture.get(name) || [],
        firstVisitTimeByManhole,
        catalogBaselineCutoff
      );

      return {
        name,
        total,
        visited,
        remaining: Math.max(total - visited, 0),
        rate,
        complete,
        earnedAt,
        earnedTotal,
        earnedCount,
        manholes: (manholesByPrefecture.get(name) || [])
          .map((manhole) => ({
            id: manhole.id,
            title: manhole.title || `${name}${manhole.municipality || ''}`,
            prefecture: name,
            municipality: manhole.municipality,
            pokemons: Array.isArray(manhole.pokemons) ? manhole.pokemons : [],
            visited: visitedSet?.has(manhole.id) ?? false,
            latestPublicPhotoId: latestPublicPhotoIdByManhole.get(manhole.id)?.photoId || null,
          }))
          .sort((a, b) => {
            if (Number(b.visited) !== Number(a.visited)) return Number(b.visited) - Number(a.visited);
            return a.id - b.id;
          }),
      };
    })
    .sort((a, b) => {
      // バッジ棚は「獲得済みか」で並ぶ。新設で現在は未達でも、獲得済みは前に出す
      const aEarned = a.earnedAt ? 1 : 0;
      const bEarned = b.earnedAt ? 1 : 0;
      if (bEarned !== aEarned) return bEarned - aEarned;
      if (b.rate !== a.rate) return b.rate - a.rate;
      if (b.visited !== a.visited) return b.visited - a.visited;
      return a.name.localeCompare(b.name, 'ja');
    });

  // 棚に並ぶバッジ枚数と一致させるため、現在の達成状況ではなく獲得済みで数える
  const completedPrefectureCount = prefectures.filter((prefecture) => prefecture.earnedAt).length;
  const totalManholeCount = manholeRows.length;
  const allManholeIds = new Set(manholeRows.map((manhole) => manhole.id));
  const visitedManholeIds = new Set(
    Array.from(visitedIdsByPrefecture.values()).flatMap((ids) => Array.from(ids))
  );
  const validVisitedManholeIds = Array.from(visitedManholeIds).filter((id) =>
    allManholeIds.has(id)
  );
  const validVisitedManholeCount = validVisitedManholeIds.length;

  const collectedPokemonNames = new Set<string>();
  validVisitedManholeIds.forEach((id) => {
    (pokemonsByManhole.get(id) || []).forEach((name) => collectedPokemonNames.add(name));
  });

  return {
    userId: trimmedUserId,
    displayName,
    prefectures,
    completedPrefectureCount,
    totalPrefectureCount,
    visitedManholeCount: validVisitedManholeCount,
    totalManholeCount,
    completionRate: toRate(validVisitedManholeCount, totalManholeCount),
    pokedex: {
      collected: collectedPokemonNames.size,
      total: totalPokemonCount,
      rate: toRate(collectedPokemonNames.size, totalPokemonCount),
      collectedNames: Array.from(collectedPokemonNames).sort((a, b) => a.localeCompare(b, 'ja')),
    },
  };
}

export const loadPublicUserPrefectureProgress = cache(
  (userId: string) => loadPublicUserPrefectureProgressImpl(userId)
);

/**
 * 公開訪問をすでに全件読んでいるとき用（loadPublicUserVisits の progressRows）。
 * 訪問ビューを読み直さず、プロフィールとカタログだけ読む。
 */
export function loadPublicUserPrefectureProgressFromVisits(
  userId: string,
  visits: VisitProgressRow[]
): Promise<PublicUserPrefectureProgress | null> {
  return loadPublicUserPrefectureProgressImpl(userId, undefined, visits);
}

export type PublicUserPrefectureBadge = {
  userId: string;
  displayName: string;
  prefecture: PublicPrefectureProgress;
};

/**
 * 県別のバッジページ（/users/[id]/prefectures/[県]）とその OGP 用。その県の進捗と表示名だけを返す。
 *
 * 以前は全県の訪問カードを読んでから1県を選んでいた。利用者ごとに県の数だけ URL があり、
 * 1日 約3,300回 × 19KB を Supabase から出していた（2026-11-23 の edge_logs）。訪問カードを
 * その県に絞って読む。その県が無い（ポケふたの無い県・不正な名前）・利用者がいないときは null。
 */
export const loadPublicUserPrefectureBadge = cache(
  async (userId: string, prefectureName: string): Promise<PublicUserPrefectureBadge | null> => {
    const progress = await loadPublicUserPrefectureProgressImpl(userId, prefectureName);
    const prefecture = progress?.prefectures.find((item) => item.name === prefectureName);
    if (!progress || !prefecture) return null;
    return { userId: progress.userId, displayName: progress.displayName, prefecture };
  }
);
