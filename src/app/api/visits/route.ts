import { homePhoto } from '@/lib/home-feed';
import { NextRequest, NextResponse } from 'next/server';
import { createRouteHandlerClient, hasSupabaseAuthCookie } from '@/lib/supabase/route-handler';
import { cookies } from 'next/headers';
import { Database } from '@/types/database';
import { loadOwnVisitNotes } from '@/lib/own-visit-notes';
import { loadPublicDisplayNameMap } from '@/lib/public-display-names';
import { fetchSnapshotNames, withSnapshotName } from '@/lib/manhole-snapshot';
import {
  LATEST_COMMENT_BATCH_LIMIT,
  LATEST_COMMENT_LOOKBACK,
  LATEST_COMMENT_MAX_MANHOLES,
  pickLatestComments,
  toLatestCommentPreview,
  type LatestManholeComment,
} from '@/lib/latest-manhole-comment';
import { verifyUser, authUnavailableResponse } from '@/lib/supabase/verified-user';

/**
 * 蓋ごとの最新の口コミの抜粋。蓋をまたいで新しい順に1回で読み、上限で切られて
 * 抜粋を作れなかった蓋だけ蓋ごとに読み直す（pickLatestComments）。抜粋は飾りなので、
 * 取れなかった蓋は null にして一覧は返す。
 */
async function loadLatestManholeComments(
  supabase: Awaited<ReturnType<typeof createRouteHandlerClient>>,
  manholeIds: number[]
): Promise<Array<readonly [number, LatestManholeComment | null]>> {
  if (manholeIds.length === 0) return [];

  const { data, error } = await supabase
    .from('manhole_comment')
    .select('manhole_id, content, created_at')
    .in('manhole_id', manholeIds)
    .is('parent_comment_id', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(LATEST_COMMENT_BATCH_LIMIT);
  if (error) {
    console.warn('Failed to load latest manhole comments:', error);
    return manholeIds.map((id) => [id, null] as const);
  }

  const rows = (data || []) as Array<{ manhole_id: number | null; content: string | null; created_at: string | null }>;
  const { previews, refetch } = pickLatestComments(rows, manholeIds, rows.length >= LATEST_COMMENT_BATCH_LIMIT);

  await Promise.all(
    refetch.map(async (manholeId) => {
      const { data: one, error: oneError } = await supabase
        .from('manhole_comment')
        .select('content, created_at')
        .eq('manhole_id', manholeId)
        .is('parent_comment_id', null)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(LATEST_COMMENT_LOOKBACK);
      if (oneError) console.warn('Failed to load latest manhole comment:', manholeId, oneError);
      previews.set(manholeId, oneError ? null : toLatestCommentPreview(one || []));
    })
  );

  return manholeIds.map((id) => [id, previews.get(id) ?? null] as const);
}

/**
 * カードの先頭は場所の代表として使われるため、蓋写真を風景より優先する。
 * 風景しかない投稿は残し、呼び出し側で分類ラベルを表示する。同じ種類の中では新しい順。
 */
function sortVisitPhotos<T extends { is_landscape?: boolean | null; created_at?: string | null; id: unknown }>(photos: T[]): T[] {
  return [...photos].sort((a, b) => {
    if (Boolean(a.is_landscape) !== Boolean(b.is_landscape)) {
      return a.is_landscape ? 1 : -1;
    }
    const createdDiff = Date.parse(b.created_at || '') - Date.parse(a.created_at || '');
    if (Number.isFinite(createdDiff) && createdDiff !== 0) return createdDiff;
    return String(b.id).localeCompare(String(a.id));
  });
}

/**
 * @swagger
 * /api/visits:
 *   get:
 *     summary: 訪問記録一覧を取得
 *     tags: [visits]
 *     description: 認証ユーザーの訪問記録一覧を取得します。
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: query
 *         name: prefecture
 *         schema:
 *           type: string
 *         description: 都道府県でフィルタ
 *       - in: query
 *         name: with_photos
 *         schema:
 *           type: boolean
 *         description: 写真付きのみ
 *       - in: query
 *         name: with_location
 *         schema:
 *           type: boolean
 *         description: 撮影位置（写真の GPS）がある訪問のみ
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 100
 *         description: 取得件数
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *         description: オフセット
 *     responses:
 *       200:
 *         description: 訪問記録一覧
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 authenticated:
 *                   type: boolean
 *                 visits:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Visit'
 *                 stats:
 *                   type: object
 *                   properties:
 *                     total_visits:
 *                       type: integer
 *                     total_photos:
 *                       type: integer
 *                     prefectures:
 *                       type: array
 *                       items:
 *                         type: string
 *       401:
 *         description: 未認証（空の配列を返す）
 *   post:
 *     summary: 訪問記録を作成
 *     tags: [visits]
 *     description: 新しい訪問記録を作成します。
 *     security:
 *       - cookieAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - shot_at
 *             properties:
 *               manhole_id:
 *                 type: integer
 *                 nullable: true
 *               shot_at:
 *                 type: string
 *                 format: date-time
 *               shot_location:
 *                 type: string
 *                 nullable: true
 *               note:
 *                 type: string
 *                 nullable: true
 *     responses:
 *       200:
 *         description: 訪問記録作成成功
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 visit:
 *                   $ref: '#/components/schemas/Visit'
 *       401:
 *         description: 認証が必要
 *       400:
 *         description: バリデーションエラー
 */
export async function GET(request: NextRequest) {
  try {
    // セッション更新の前に、元のリクエストに認証クッキーがあったかを記録する。
    const hasAuthCookie = await hasSupabaseAuthCookie();
    const supabase = await createRouteHandlerClient({ cookies });
    const { searchParams } = new URL(request.url);

    // Optional filters
    const prefecture = searchParams.get('prefecture');
    const withPhotos = searchParams.get('with_photos');
    const limit = parseInt(searchParams.get('limit') || '100');
    const offset = parseInt(searchParams.get('offset') || '0');
    const orderByRaw = searchParams.get('order_by');
    const includeManholeTags = searchParams.get('include_manhole_tags') === 'true';
    // 蓋1つにつき1問い合わせ増えるので、トップのフィードだけが明示して求める
    const withLatestComment = searchParams.get('with_latest_comment') === 'true';
    const withGiftAvailability = searchParams.get('with_gift_availability') === 'true';
    // トップのフィードは撮影位置（写真の GPS）がある投稿だけにする。位置の無い写真は
    // まとめて上げられることが多く、新着の大半を埋めてしまう
    const withLocation = searchParams.get('with_location') === 'true';
    const manholeTagFields = includeManholeTags
      ? `,
            titles,
            hashtags,
            title_tags`
      : '';

    // Default keeps existing behavior; home feed can override with order_by=created_at
    const orderBy: 'shot_at' | 'created_at' = orderByRaw === 'created_at' ? 'created_at' : 'shot_at';

    // 都道府県の絞り込みは **range() より前** に効かせる。
    //
    // 以前はここに中身の無い `if (prefecture) {}` があり、実際の絞り込みは
    // ページングで切り出した後の配列に対して行われていた。つまり
    // `?prefecture=宮崎県&limit=12` は「全国の最新12件のうち宮崎県のもの」しか
    // 返さず、県内に投稿が何十件あっても 0 件になるのが普通だった。
    // （`/api/manholes` の `no_photos` が踏んだのと同じ形。）
    //
    // 埋め込みを `!inner` にすると PostgREST が join して絞ってくれる。指定が
    // 無いときは今までどおり外部結合のままにする。`!inner` を常時付けると、
    // manhole_id が無い訪問記録が一覧から黙って消える。
    const manholeEmbed = prefecture ? 'manhole:manhole_id!inner' : 'manhole:manhole_id';

    // `with_photos=true` も同じ理由で join 側に寄せる。これも後段の配列 filter
    // だけだったので、`?with_photos=true&limit=12` が返すのは「最新12件のうち
    // 写真があったもの」で、12件を下回るのが当たり前だった（トップのフィードが
    // まさにこの形で、ページごとに枚数が揃わない）。写真が1枚も無い訪問記録を
    // join で落とせば、limit の意味が「写真つきをN件」になる。
    const photoEmbed = withPhotos === 'true' ? 'photos:photo!inner' : 'photos:photo';

    // 蓋の表示名は図鑑のスナップショットの name を正本にする（Supabase の manhole には無い）。
    // Supabase の問い合わせと並行して取りに行く（上限つき。時間切れなら title に落ちる）
    // トップはギフト・募集欄用にブラウザが同じ図鑑を読む。API 側ではその取得を待たない。
    const homeRequested = searchParams.get('view') === 'home' && withPhotos === 'true' && !hasAuthCookie;
    const snapshotNamesPromise = homeRequested ? new Map<number, string>() : fetchSnapshotNames();

    // Get user (optional - for authenticated users)
    // 未ログインでも読めるが、ログイン中なら本人の訪問を返す。Auth に届かないときに
    // 未ログイン（authenticated: false・訪問0件）として返すと本人の記録が消えたように見えるので止める
    const { user: authUser, unavailable: authUnavailable } = await verifyUser(supabase);
    if (authUnavailable) return authUnavailableResponse();
    const viewerUserId = authUser?.id ?? null;

    // `view=manhole_ids`: どの蓋を訪れたかだけを返す軽い形。
    // マンホール詳細の「この県で何枚」は、以前は自分の訪問を写真・AI タグごと最大1000件読んでいた
    // （2026-11-29 のアクセスログで1日 約220回）。蓋の id と県だけなら応答は数十分の1になる。
    // 対象（ログイン中は自分の訪問、未ログインは公開訪問）と県の絞り込みは通常の形と同じ。
    if (searchParams.get('view') === 'manhole_ids') {
      // with_photos は写真を !inner で結合して絞る（photoEmbed）。写真の中身は返さない
      const idsSelect = `manhole_id, ${manholeEmbed} (id, prefecture)`
        + (withPhotos === 'true' ? `, ${photoEmbed} (id)` : '');
      let idsQuery = viewerUserId
        ? supabase.from('visit').select(idsSelect).eq('user_id', viewerUserId)
        : supabase.from('visit').select(idsSelect).eq('is_public', true);
      idsQuery = idsQuery.not('manhole_id', 'is', null);
      if (prefecture) {
        idsQuery = idsQuery.eq('manhole.prefecture', prefecture);
      }
      if (withLocation) {
        idsQuery = idsQuery.not('shot_location', 'is', null);
      }
      const { data: idRows, error: idsError } = await idsQuery
        .order(orderBy, { ascending: false })
        .range(offset, offset + limit - 1);
      if (idsError) {
        console.error('Error fetching visited manhole ids:', idsError);
        return NextResponse.json({ success: false, error: 'Failed to fetch visits' }, { status: 500 });
      }
      return NextResponse.json({
        success: true,
        authenticated: Boolean(viewerUserId),
        visits: (idRows || []).map((row: any) => ({
          manhole_id: row.manhole_id,
          manhole: row.manhole ? { id: row.manhole.id, prefecture: row.manhole.prefecture } : null,
        })),
      }, {
        headers: {
          // 通常の形と同じ規則（下の Cache-Control の説明を参照）
          'Cache-Control': viewerUserId || hasAuthCookie
            ? 'private, no-store'
            : 'public, s-maxage=60, stale-while-revalidate=300',
        },
      });
    }

    // `view=stamps`: 訪問ごとに id・蓋・撮影日時と写真の id だけを返す軽い形。
    // 「近く」は自分の訪問を蓋ごとに1件選んでサムネを出すだけだが、以前は写真・AI タグ・蓋の情報に
    // いいね・コメント数まで付けて全件（limit=10000）読んでいた（2026-11-29 のアクセスログで1日 約170回）。
    // 対象（ログイン中は自分の訪問、未ログインは公開訪問）・prefecture / with_photos / with_location の絞り込み・
    // 写真の並び・Cache-Control の規則は通常の形と同じ。
    if (searchParams.get('view') === 'stamps') {
      // 県で絞るときだけ蓋を !inner で結合する（manholeEmbed）。絞り込みは通常の形と同じく range() より前
      const stampSelect = `id, manhole_id, shot_at, ${photoEmbed} (id, is_landscape, created_at)`
        + (prefecture ? `, ${manholeEmbed} (prefecture)` : '');
      let stampQuery = viewerUserId
        ? supabase.from('visit').select(stampSelect).eq('user_id', viewerUserId)
        : supabase.from('visit').select(stampSelect).eq('is_public', true);
      if (prefecture) {
        stampQuery = stampQuery.eq('manhole.prefecture', prefecture);
      }
      if (withLocation) {
        stampQuery = stampQuery.not('shot_location', 'is', null);
      }
      const { data: stampRows, error: stampError } = await stampQuery
        .order(orderBy, { ascending: false })
        .range(offset, offset + limit - 1);
      if (stampError) {
        console.error('Error fetching visit stamps:', stampError);
        return NextResponse.json({ success: false, error: 'Failed to fetch visits' }, { status: 500 });
      }
      return NextResponse.json({
        success: true,
        authenticated: Boolean(viewerUserId),
        visits: (stampRows || []).map((row: any) => ({
          id: row.id,
          manhole_id: row.manhole_id,
          shot_at: row.shot_at,
          photos: sortVisitPhotos(Array.isArray(row.photos) ? row.photos : []).map((photo: any) => ({
            id: photo.id,
            is_landscape: photo.is_landscape,
            url: `/api/photo/${photo.id}`,
            thumbnail_url: `/api/photo/${photo.id}?size=small`,
          })),
        })),
      }, {
        headers: {
          'Cache-Control': viewerUserId || hasAuthCookie
            ? 'private, no-store'
            : 'public, s-maxage=60, stale-while-revalidate=300',
        },
      });
    }

    // 総数は数えない。以前は with_location のときだけ count: 'exact' で数えていたが、
    // 公開訪問が1万件近くになり、写真との結合ごと数えるのが重くなった。CDN のキャッシュが
    // 切れた直後の1回が statement timeout（anon は約3秒）で 500 になり、トップのフィードが
    // 空のまま出ることがあった（2026-11-24）。次のページの有無は、呼び出し側が limit を
    // 1件多めに求めて判断する

    // 最新の投稿では各訪問の先頭写真と蓋の口コミだけを使う。
    // ログイン中の本人用一覧や他の利用側のレスポンスは変えない。
    const home = homeRequested && !viewerUserId;
    // Build query
    let query;
    if (viewerUserId) {
      // ✅ ログイン時: 従来通り、自分の訪問記録のみ
      // 列を名指しする。`*` は SELECT を渡していない note（20261012110000）まで要求して
      // 42501 になる。note は下で get_own_visit_notes() から足す。
      query = supabase
        .from('visit')
        .select(`
          id,
          user_id,
          manhole_id,
          shot_at,
          shot_location,
          comment,
          is_public,
          created_at,
          updated_at,
          totals:visit_like(count),
          mine:visit_like(id),
          ${manholeEmbed} (
            id,
            title,
            prefecture,
            municipality,
            building,
            pokemons${manholeTagFields}
          ),
          ${photoEmbed} (
            id,
            is_landscape,
            ai_tags,
            file_size,
            width,
            height,
            created_at
          )
        `)
        .eq('user_id', viewerUserId)
        .eq('mine.user_id', viewerUserId);
    } else {
      // ✅ 未ログイン時: 公開(is_public=true)の訪問記録を返す（noteは返さない）
      query = supabase
        .from('visit')
        .select(`
          id,
          user_id,
          manhole_id,
          shot_at,
          shot_location,
          comment,
          is_public,
          created_at,
          updated_at,
          totals:visit_like(count),
          ${manholeEmbed} (
            id,
            title,
            prefecture,
            municipality,
            building,
            pokemons${manholeTagFields}
          ),
          ${photoEmbed} (
            id,
            is_landscape,
            ai_tags,
            file_size,
            width,
            height,
            created_at
          )
        `)
        .eq('is_public', true);
    }

    // フィルタは order/range より先。supabase-js は order() を呼んだ時点で
    // TransformBuilder になり、そこから先は eq() を生やせない。
    if (prefecture) {
      query = query.eq('manhole.prefecture', prefecture);
    }
    if (withLocation) {
      query = query.not('shot_location', 'is', null);
    }

    const ordered = query.order(orderBy, { ascending: false });
    if (home) {
      // sortVisitPhotos と同じ順序。複数枚の投稿でも DB から1枚だけ返す。
      ordered.order('is_landscape', { referencedTable: 'photos' })
        .order('created_at', { referencedTable: 'photos', ascending: false })
        .order('id', { referencedTable: 'photos', ascending: false })
        .limit(1, { referencedTable: 'photos' });
    }
    const { data: visits, error } = await ordered.range(offset, offset + limit - 1);

    if (error) {
      console.error('Error fetching visits:', error);
      return NextResponse.json({
        success: false,
        error: 'Failed to fetch visits',
        details: error.message
      }, { status: 500 });
    }

    // ✅ ソーシャル機能の情報を取得
    const visitIds = (visits || []).map(v => v.id);
    const manholeIds = Array.from(
      new Set(
        (visits || [])
          .map((visit: any) => visit.manhole_id)
          .filter((id: any): id is number => typeof id === 'number' && Number.isFinite(id))
      )
    );

    const uniqueUserIds = Array.from(
      new Set((visits || []).map((visit: any) => visit.user_id).filter(Boolean))
    );

    // コメント数・ブックマーク状態・投稿者表示名は互いに独立なので並列取得
    const [
      { data: commentCounts },
      { data: manholeCommentStats },
      latestManholeCommentEntries,
      giftAvailability,
      { data: bookmarks },
      displayNameMap,
      publicUserIdsResult,
    ] = await Promise.all([
      home ? Promise.resolve({ data: [] }) : supabase
        .from('visit_comment')
        .select('visit_id')
        .in('visit_id', visitIds),
      // 件数は集計ビューから取る。行を全部持ってきて数えると、蓋の口コミが
      // 合計で max_rows（1000）を超えたところで黙って切られて少なく出る。
      // ビューは型定義に無いので any で通す。
      manholeIds.length > 0
        ? (supabase as any)
          .from('manhole_comment_stats')
          .select('manhole_id, comment_count')
          .in('manhole_id', manholeIds)
        : Promise.resolve({ data: [] as any[] }),
      withLatestComment
        ? loadLatestManholeComments(supabase, manholeIds.slice(0, LATEST_COMMENT_MAX_MANHOLES))
        : Promise.resolve([] as Array<readonly [number, LatestManholeComment | null]>),
      withGiftAvailability && manholeIds.length > 0
        ? supabase.rpc('get_manhole_gift_availability', { p_manhole_ids: manholeIds.slice(0, 24) })
        : null,
      viewerUserId
        ? supabase
          .from('visit_bookmark')
          .select('visit_id')
          .eq('user_id', viewerUserId)
          .in('visit_id', visitIds)
        : Promise.resolve({ data: [] as any[] }),
      loadPublicDisplayNameMap(supabase, uniqueUserIds),
      // ✅ public_user_id は「公開訪問を持つユーザー」限定のRPCで解決する
      // (app_user.id への直接SELECT権限は削除済み。RPC自体が存在しなくても
      // エンドポイント全体を落とさないよう、失敗時はログのみで空扱いにする)
      uniqueUserIds.length > 0
        ? supabase
          .rpc('get_public_user_ids' as never, { p_auth_uids: uniqueUserIds } as never)
          .then(
            (result: any) => result,
            (err: any) => ({ data: null, error: err })
          )
        : Promise.resolve({ data: [] as any[], error: null }),
    ]);

    // 各訪問記録のコメント数・状態を集計
    const commentsMap = new Map<string, number>();
    const manholeCommentsMap = new Map<number, number>();
    ((manholeCommentStats as any[]) || []).forEach((row: any) => {
      if (typeof row?.manhole_id !== 'number') return;
      manholeCommentsMap.set(row.manhole_id, Number(row.comment_count) || 0);
    });
    const latestManholeCommentMap = new Map(latestManholeCommentEntries);
    if (giftAvailability?.error) {
      console.warn('Failed to load gift availability:', giftAvailability.error);
    }
    const giftAvailabilityMap = new Map(
      giftAvailability?.data?.map((row) => [row.manhole_id, row.available_until])
    );
    const bookmarksSet = new Set<string>();

    visitIds.forEach(id => {
      commentsMap.set(id, 0);
    });

    (commentCounts || []).forEach(comment => {
      const current = commentsMap.get(comment.visit_id) || 0;
      commentsMap.set(comment.visit_id, current + 1);
    });

    (bookmarks || []).forEach(bookmark => {
      bookmarksSet.add(bookmark.visit_id);
    });

    const snapshotNames = await snapshotNamesPromise;

    // Post-process data
    // ログイン時は自分の訪問だけを返しているので、その note を本人用の関数で足す。
    // 未ログインでは null（note キーごと落とす）。
    const ownVisitNotes = viewerUserId ? await loadOwnVisitNotes(supabase, visitIds) : null;

    const processedVisits = (visits || []).map(visit => {
      const photos = Array.isArray(visit.photos) ? sortVisitPhotos(visit.photos) : [];
      // 手書きの Database 型には逆参照の定義がない。
      const reactions = visit as unknown as { totals: { count: number }[]; mine?: { id: string }[] };
      const commentCount = commentsMap.get(visit.id) || 0;
      const manholeCommentCount = typeof visit.manhole_id === 'number'
        ? manholeCommentsMap.get(visit.manhole_id) || 0
        : 0;
      const isBookmarked = bookmarksSet.has(visit.id);

      return {
        id: visit.id,
        user_id: visit.user_id,
        manhole_id: visit.manhole_id,
        manhole: withSnapshotName(visit.manhole as any, snapshotNames),
        shot_at: visit.shot_at,
        shot_location: visit.shot_location,
        // 未ログイン(anon)レスポンスでは undefined にして JSON.stringify にキーごと
        // 落としてもらう（null だとキー自体は残ってしまい "note フィールドを返さない"
        // 要件を満たせない）。ログイン時は本人の note（無ければ null）
        note: ownVisitNotes ? ownVisitNotes.get(visit.id) ?? null : undefined,
        comment: visit.comment,
        is_public: visit.is_public,
        created_at: visit.created_at,
        updated_at: visit.updated_at,
        photos: photos.map((photo: any) => ({
          id: photo.id,
          is_landscape: photo.is_landscape,
          ai_tags: photo.ai_tags ?? null,
          file_size: photo.file_size,
          width: photo.width,
          height: photo.height,
          created_at: photo.created_at,
          // Generate URL based on storage key
          url: `/api/photo/${photo.id}`,
          thumbnail_url: `/api/photo/${photo.id}?size=small`
        })),
        // ✅ ソーシャル機能の情報
        likes_count: reactions.totals?.[0]?.count ?? 0,
        is_liked: Boolean(reactions.mine?.length),
        comments_count: commentCount,
        manhole_comments_count: manholeCommentCount,
        latest_manhole_comment: typeof visit.manhole_id === 'number'
          ? latestManholeCommentMap.get(visit.manhole_id) ?? null
          : null,
        ...(withGiftAvailability && {
          manhole_gift_available_until: visit.manhole_id == null
            ? null
            : giftAvailabilityMap.get(visit.manhole_id) ?? null,
        }),
        is_bookmarked: isBookmarked
      };
    });

    // Enrich with poster display_name / public_user_id
    const publicUserIdMap = new Map<string, string | null>();
    if (publicUserIdsResult?.error) {
      // RPC未適用/失敗時もエンドポイント自体は壊さず、public_user_id は null 扱いにする
      console.warn('Failed to load public_user_id via get_public_user_ids RPC:', publicUserIdsResult.error);
    }
    ((publicUserIdsResult?.data as any[]) || []).forEach((row: any) => {
      if (row?.auth_uid) {
        publicUserIdMap.set(row.auth_uid, row.public_user_id ?? null);
      }
    });
    // user_id（auth UID）は返さない。未ログインでも読める応答なので、投稿者は public_user_id で指し、
    // 「自分の訪問か」はここで判定した is_own で渡す。
    const enrichedVisits = processedVisits.map(({ user_id: authUid, ...v }: any) => ({
      ...v,
      is_own: Boolean(viewerUserId && authUid === viewerUserId),
      display_name: displayNameMap.get(authUid) ?? null,
      public_user_id: publicUserIdMap.get(authUid) ?? null,
    }));

    // Apply client-side filters if needed
    let filteredVisits = enrichedVisits;

    // 絞り込み自体はクエリ側（!inner + eq）で済んでいる。ここは保険。
    // 埋め込みの形が変わって join が効かなくなったときに、県外の投稿が
    // 都道府県ページへ黙って混ざるより、0件になって気付ける方がよい。
    if (prefecture) {
      filteredVisits = filteredVisits.filter(
        (visit: any) => visit.manhole?.prefecture === prefecture
      );
    }

    if (withPhotos === 'true') {
      filteredVisits = filteredVisits.filter(
        (visit: any) => visit.photos.length > 0
      );
    }

    if (home) {
      const cards = filteredVisits.map((visit) => ({
        id: visit.id,
        manhole_id: visit.manhole_id,
        manhole: visit.manhole,
        shot_at: visit.shot_at,
        created_at: visit.created_at,
        display_name: visit.display_name,
        public_user_id: visit.public_user_id,
        photos: visit.photos.slice(0, 1).map(homePhoto),
        likes_count: visit.likes_count,
        manhole_comments_count: visit.manhole_comments_count,
        latest_manhole_comment: visit.latest_manhole_comment,
        manhole_gift_available_until: visit.manhole_gift_available_until,
      }));
      return NextResponse.json({ success: true, visits: cards }, {
        headers: {
          'Cache-Control': hasAuthCookie
            ? 'private, no-store'
            : 'public, s-maxage=30, stale-while-revalidate=120',
        },
      });
    }

    // Calculate stats
    const stats = {
      total_visits: filteredVisits.length,
      total_photos: filteredVisits.reduce(
        (sum: number, visit: any) => sum + visit.photos.length,
        0
      ),
      prefectures: Array.from(
        new Set(
          filteredVisits
            .map((visit: any) => visit.manhole?.prefecture)
            .filter(Boolean)
        )
      ),
      date_range: {
        first: filteredVisits.length > 0
          ? filteredVisits[filteredVisits.length - 1].shot_at
          : null,
        last: filteredVisits.length > 0
          ? filteredVisits[0].shot_at
          : null
      }
    };

    return NextResponse.json({
      success: true,
      authenticated: !!viewerUserId,
      visits: filteredVisits,
      stats,
      pagination: {
        limit,
        offset,
        total: filteredVisits.length,
      }
    }, {
      headers: {
        // 匿名レスポンスは全員同一(is_liked/is_bookmarked 常に false)なので
        // CDN で共有キャッシュさせ、Lambda 起動ごと削減する。
        // 認証クッキー付きのリクエストは、ログイン判定の結果にかかわらずキャッシュ禁止。
        // セッション更新の Set-Cookie が共有キャッシュに乗ると別人に配られる。
        'Cache-Control': viewerUserId || hasAuthCookie
          ? 'private, no-store'
          // ギフトの有無は 30 秒で入れ替えるが、切れた直後に待たせると DB の重さがそのまま
          // 利用者に出るので、裏で取り直す間は古い応答を返す
          : withGiftAvailability ? 'public, s-maxage=30, stale-while-revalidate=120' : 'public, s-maxage=60, stale-while-revalidate=300',
      },
    });

  } catch (error: any) {
    console.error('Unexpected error fetching visits:', error);
    return NextResponse.json({
      success: false,
      error: 'Unexpected error',
      details: error?.message || 'Unknown error'
    }, { status: 500 });
  }
}
