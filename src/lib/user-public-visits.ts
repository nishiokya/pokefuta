import 'server-only';
import { cache } from 'react';
import {
  FALLBACK_DISPLAY_NAME,
  getPublicLiveClient,
  loadPublicUserPrefectureProgress,
  loadPublicUserPrefectureProgressFromVisits,
  type PublicProfileRow,
  type PublicUserPrefectureProgress,
  type VisitProgressRow,
} from '@/lib/user-prefecture-progress';
import { loadPublicVisitStats } from '@/lib/public-visit-stats';
import { aiTagsFromCardColumns, cardAiTagSelect, type CardAiTagColumns } from '@/lib/photo-ai-tags';

export type PublicVisitManhole = {
  id: number;
  title: string | null;
  prefecture: string | null;
  municipality: string | null;
  pokemons: string[];
};

export type PublicVisit = {
  id: string;
  manholeId: number | null;
  shotAt: string | null;
  comment: string | null;
  createdAt: string | null;
  manhole: PublicVisitManhole | null;
  photoIds: string[];
  isLandscape: boolean;
  /**
   * 先頭写真の AI タグ（photo.ai_tags）のうち、カードで使う項目だけ（CARD_AI_TAG_FIELDS）。
   * 表示は src/lib/photo-ai-tags.ts
   */
  aiTags: unknown;
};

export type PublicUserVisits = {
  userId: string;
  displayName: string;
  bio: string | null;
  xUrl: string | null;
  instagramUrl: string | null;
  // 募集スイッチが OFF のユーザーでは常に null。出し分けは get_public_profile() 側で行う
  pokemonGoFriendCode: string | null;
  pokemonGoFriendNote: string | null;
  /** アイコンの写真ID。本人の公開訪問の写真のときだけ入る（get_public_avatar_photo_id） */
  avatarPhotoId: string | null;
  totalVisits: number;
  prefectureCount: number;
  visits: PublicVisit[];
  isTruncated: boolean;
  /**
   * 公開訪問を全件読めたとき（VISIT_LIMIT 未満）だけ入る、進み具合の集計用の行。
   * loadPublicUserProgressFor() がこれを使い、同じ訪問をもう一度読まない。
   */
  progressRows: VisitProgressRow[] | null;
};

/** public_user_visit_card の行。ビューは平坦なので埋め込みの配列/オブジェクト分岐が要らない */
type VisitPublicRow = {
  id: string;
  manhole_id: number | null;
  shot_at: string | null;
  comment: string | null;
  created_at: string | null;
  manhole_title: string | null;
  manhole_prefecture: string | null;
  manhole_municipality: string | null;
  manhole_pokemons: string[] | null;
  latest_photo_id: string | null;
  latest_photo_is_landscape: boolean | null;
  latest_photo_created_at: string | null;
} & CardAiTagColumns;

const VISIT_LIMIT = 500;
async function loadPublicUserVisitsImpl(userId: string): Promise<PublicUserVisits | null> {
  // プロフィールも訪問も常に取り直す。非公開に戻した訪問の comment・写真ID・日時が
  // キャッシュで生き残ると、「もう見せたくない」という操作が効かなくなる。
  const liveClient = getPublicLiveClient();

  if (!liveClient) {
    throw new Error('Supabase client is not configured');
  }

  const trimmedUserId = userId.trim();
  if (!trimmedUserId) return null;

  const [{ data: userInfo, error: userInfoError }, avatarPhotoId] = await Promise.all([
    liveClient.rpc('get_public_profile' as never, { p_user_id: trimmedUserId } as never),
    loadPublicAvatarPhotoId(liveClient, trimmedUserId),
  ]);

  if (userInfoError) {
    throw new Error(userInfoError.message);
  }

  const appUserRow = (userInfo as PublicProfileRow[] | null)?.[0] ?? null;
  if (!appUserRow) {
    return null;
  }

  const displayName = appUserRow.display_name || FALLBACK_DISPLAY_NAME;

  // 公開IDで直接引く。auth_uid は使わない。
  // note / shot_location はビューの列に無いので、うっかり選ぶこと自体ができない。
  //
  // カード一覧(500件上限)と、正確な総数・都道府県数の集計を並列取得。
  // 500件上限だけで totalVisits/prefectureCount を計算すると、公開訪問が500件を超える
  // ユーザーで数値が実態より小さく出てしまうため、集計は別に出す（本人の共有文と同じ関数）。
  const [{ data: visits, error: visitsError }, stats] = await Promise.all([
    liveClient
      .from('public_user_visit_card')
      .select(
        'id, manhole_id, shot_at, comment, created_at,' +
        ' manhole_title, manhole_prefecture, manhole_municipality, manhole_pokemons,' +
        ' latest_photo_id, latest_photo_is_landscape, latest_photo_created_at, ' +
        // ai_tags はカードで使う項目だけ（Egress 対策。src/lib/photo-ai-tags.ts の CARD_AI_TAG_FIELDS）
        cardAiTagSelect('latest_photo_ai_tags')
      )
      .eq('public_user_id', trimmedUserId)
      .order('shot_at', { ascending: false })
      .limit(VISIT_LIMIT),
    loadPublicVisitStats(liveClient, trimmedUserId),
  ]);

  if (visitsError) {
    throw new Error(visitsError.message);
  }

  const visitRows = ((visits || []) as unknown as VisitPublicRow[]);

  const publicVisits: PublicVisit[] = visitRows.map((visit) => ({
    id: visit.id,
    manholeId: visit.manhole_id,
    shotAt: visit.shot_at,
    comment: visit.comment,
    createdAt: visit.created_at,
    // manhole_id が無い訪問はビューでも LEFT JOIN なので全列 null になる
    manhole: visit.manhole_id === null
      ? null
      : {
          id: visit.manhole_id,
          title: visit.manhole_title,
          prefecture: visit.manhole_prefecture,
          municipality: visit.manhole_municipality,
          pokemons: Array.isArray(visit.manhole_pokemons) ? visit.manhole_pokemons : [],
        },
    photoIds: visit.latest_photo_id ? [visit.latest_photo_id] : [],
    isLandscape: visit.latest_photo_is_landscape === true,
    aiTags: aiTagsFromCardColumns(visit),
  }));

  // 件数が取れなかったとき（null → 0）でも、一覧に出している枚数より小さくはしない
  const totalVisits = Math.max(stats.totalVisits, publicVisits.length);

  return {
    userId: trimmedUserId,
    displayName,
    bio: appUserRow.bio || null,
    xUrl: appUserRow.x_url || null,
    instagramUrl: appUserRow.instagram_url || null,
    pokemonGoFriendCode: appUserRow.pokemon_go_friend_code || null,
    pokemonGoFriendNote: appUserRow.pokemon_go_friend_note || null,
    avatarPhotoId,
    totalVisits,
    prefectureCount: stats.prefectureCount,
    visits: publicVisits,
    isTruncated: totalVisits > publicVisits.length,
    // 件数（count）ではなく、実際に返った行数で「全件読めたか」を決める。
    // 上限ちょうどのときは501件目があるかもしれないので、読み直す側に回す
    progressRows: visitRows.length < VISIT_LIMIT
      ? visitRows.map((visit) => ({
          manhole_id: visit.manhole_id,
          shot_at: visit.shot_at,
          created_at: visit.created_at,
          manhole_prefecture: visit.manhole_prefecture,
          latest_photo_id: visit.latest_photo_id,
          latest_photo_is_landscape: visit.latest_photo_is_landscape,
          latest_photo_created_at: visit.latest_photo_created_at,
        }))
      : null,
  };
}

/**
 * 公開ページのアイコン。取れなければ null（アイコン無し）で、ページは落とさない。
 * マイグレーション（20261106150000）の適用前にデプロイが先に出た窓でも、
 * 公開ページそのものが 500 にならないようにする。
 */
async function loadPublicAvatarPhotoId(
  client: NonNullable<ReturnType<typeof getPublicLiveClient>>,
  userId: string
): Promise<string | null> {
  try {
    const { data, error } = await client.rpc(
      'get_public_avatar_photo_id' as never,
      { p_user_id: userId } as never
    );
    if (error) {
      console.warn('Failed to load public avatar:', error.message);
      return null;
    }
    return typeof data === 'string' ? data : null;
  } catch {
    return null;
  }
}

export const loadPublicUserVisits = cache(loadPublicUserVisitsImpl);

/**
 * 公開スタンプ帳の進み具合（都道府県・ポケモンの集計）。
 *
 * 以前はカード一覧（最大500件）を読んだあと、集計のために同じビューを全件もう一度読んでいた。
 * 2026-11-28 の edge_logs で1日 約1,800回 × 47KB あり、Supabase の Egress の1割ほどを占めていた。
 * 一覧で全件読めた人（公開訪問が500件未満）はその行を使い、読み直すのは500件以上の人だけにする。
 * どちらも live 側（キャッシュしない）で読んだ行なので、非公開に戻した訪問はすぐ消えるまま。
 */
export function loadPublicUserProgressFor(
  data: PublicUserVisits
): Promise<PublicUserPrefectureProgress | null> {
  return data.progressRows
    ? loadPublicUserPrefectureProgressFromVisits(data.userId, data.progressRows)
    : loadPublicUserPrefectureProgress(data.userId);
}
