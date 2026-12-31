import { NextRequest, NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@/lib/supabase/route-handler';
import { cookies } from 'next/headers';
import { Database } from '@/types/database';
import { ensureAppUser } from '@/lib/auth/ensureAppUser';
import { getAuthUserDisplayName } from '@/lib/auth/displayName';
import { loadOwnVisitNotes } from '@/lib/own-visit-notes';
import { loadPublicDisplayNameMap } from '@/lib/public-display-names';
import sharp from 'sharp';
import { sniffImageFormat } from '@/lib/image-sniff';
import { storage, generateStorageKey, deriveSmallKey } from '@/lib/storage';
import { distanceToManholeKm, isValidCoordinates, extractCoordinatesFromWKB } from '@/lib/location';
import { allowedUploadDistanceKm } from '@/lib/upload-nearby-candidates';
import { PHOTO_SIGNED_URL_TTL_SECONDS } from '@/lib/constants';
import { classifySubmissionError } from '@/lib/api-error-code';
import { canOfferGift, giftUntilFor } from '@/lib/visit-gift';
import { getVerifiedUser, verifyUser, authUnavailableResponse } from '@/lib/supabase/verified-user';

/**
 * @swagger
 * /api/image-upload:
 *   post:
 *     summary: 写真をアップロードして訪問記録を作成
 *     tags: [photos]
 *     description: 写真ファイルをアップロードし、マンホール訪問記録を作成します。画像はR2ストレージに保存され、訪問記録とフォトレコードがデータベースに作成されます。
 *     security:
 *       - cookieAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - file
 *               - manhole_id
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *                 description: アップロードする画像ファイル（JPEG/PNG/WebP、最大2MB推奨）
 *               manhole_id:
 *                 type: integer
 *                 description: マンホールID（必須）
 *               visit_id:
 *                 type: string
 *                 format: uuid
 *                 description: 既存の訪問記録に写真を追加する場合に指定（自分の訪問記録かつmanhole_idが一致する場合のみ有効。指定時はnote/comment/is_publicは無視される）
 *               shot_at:
 *                 type: string
 *                 format: date-time
 *                 description: 撮影日時（ISO8601形式、省略時は現在時刻）
 *               note:
 *                 type: string
 *                 description: 個人メモ（常に非公開、is_publicの設定に関わらず自分だけが閲覧可能）
 *               comment:
 *                 type: string
 *                 maxLength: 500
 *                 description: 訪問コメント（is_publicがtrueの場合に他のユーザーも閲覧可能、最大500文字）
 *               is_public:
 *                 type: string
 *                 enum: ['true', 'false']
 *                 default: 'true'
 *                 description: 公開設定（true=他のユーザーもcommentを閲覧可能、false=自分だけが閲覧可能、デフォルト：公開）
 *               gift:
 *                 type: string
 *                 enum: ['true', 'false']
 *                 description: 条件を満たす新規の公開訪問に「ギフトを配れます」の印を付ける
 *               is_landscape:
 *                 type: string
 *                 enum: ['true', 'false']
 *                 default: 'false'
 *                 description: 周辺の風景写真。代表画像・蓋の写真充足率には含めない。GPS・距離条件は通常の写真と同じ。
 *               latitude:
 *                 type: number
 *                 format: float
 *                 description: 撮影位置の緯度（no_gps でなければ必須、マンホールから50m以内のみ登録可能）
 *               longitude:
 *                 type: number
 *                 format: float
 *                 description: 撮影位置の経度（no_gps でなければ必須、マンホールから50m以内のみ登録可能）
 *               no_gps:
 *                 type: string
 *                 enum: ['true']
 *                 description: >-
 *                   写真に位置情報が無い（または投稿者が古い位置情報を使わないと選んだ）とき、
 *                   マンホール詳細から選んだ manhole_id の写真として投稿する。
 *                   緯度経度が無いときだけ効き、距離の確認を飛ばす。visit_id（既存の訪問への追加）とは併用できない。
 *                   visit.location_source は DB が 'none' にし、運営が目で確かめる
 *               nearby_pick:
 *                 type: string
 *                 enum: ['true']
 *                 description: >-
 *                   50m 以内に蓋が無く、投稿者が近くの候補から manhole_id を選んだ投稿。
 *                   距離の上限を 300m に広げる。visit_id（既存の訪問への追加）とは併用できない
 *               metadata:
 *                 type: string
 *                 description: 追加メタデータ（JSON文字列）
 *     responses:
 *       200:
 *         description: アップロード成功
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: Image uploaded successfully
 *                 visit_id:
 *                   type: string
 *                   format: uuid
 *                   description: 作成された訪問記録のID
 *                 image:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                       format: uuid
 *                     filename:
 *                       type: string
 *                     content_type:
 *                       type: string
 *                     file_size:
 *                       type: integer
 *                     storage_key:
 *                       type: string
 *                     uploaded_at:
 *                       type: string
 *                       format: date-time
 *                     url:
 *                       type: string
 *                       description: 署名付きURL（1時間有効）
 *                     expires_at:
 *                       type: string
 *                       format: date-time
 *                 storage_provider:
 *                   type: string
 *                   example: r2
 *       400:
 *         description: バリデーションエラー
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: false
 *                 error:
 *                   type: string
 *                   example: manhole_id is required - photos must be linked to a manhole
 *       401:
 *         description: 認証が必要
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       500:
 *         description: サーバーエラー
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = createRouteHandlerClient({ cookies });

    // ✅ 認証チェック
    const { user: authUser, unavailable: authUnavailable } = await verifyUser(supabase);
    if (authUnavailable) return authUnavailableResponse();

    if (!authUser) {
      return NextResponse.json({
        success: false,
        error: 'Authentication required'
      }, { status: 401 });
    }

    const userId = authUser.id;
    const displayName = getAuthUserDisplayName(authUser);

    // ✅ Ensure app_user exists, auto-create if missing
    await ensureAppUser(supabase, userId, displayName);

    // Parse multipart form data
    const formData = await request.formData();
    const file = formData.get('file') as File;
    const manholeId = formData.get('manhole_id');
    const shotAt = formData.get('shot_at');
    const note = formData.get('note');
    const comment = formData.get('comment');  // 訪問コメント
    const isPublic = formData.get('is_public');  // 公開設定
    const wantsGift = formData.get('gift') === 'true';
    const latitude = formData.get('latitude');
    const longitude = formData.get('longitude');
    const exifStr = formData.get('exif');
    const existingVisitId = formData.get('visit_id');  // 既存visitへの写真追加（一括投稿用）
    const noGpsValue = formData.get('no_gps');  // マンホール詳細からの位置情報なし投稿
    const landscapeValue = formData.get('is_landscape');
    if (landscapeValue !== null && landscapeValue !== 'true' && landscapeValue !== 'false') {
      return NextResponse.json({ success: false, error: 'is_landscape must be true or false' }, { status: 400 });
    }
    const isLandscape = landscapeValue === 'true';
    // 50m 以内に蓋が無く、近くの候補（300m 以内）から投稿者が蓋を選んだ投稿。一括投稿は付けない
    const nearbyPick = formData.get('nearby_pick') === 'true' && !existingVisitId;

    let photoExif: Record<string, any> | undefined;
    if (exifStr) {
      const exifRaw = exifStr as string;
      if (exifRaw.length > 51200) {
        return NextResponse.json({ success: false, error: 'exif payload too large (max 50KB)' }, { status: 400 });
      }
      try {
        const parsed = JSON.parse(exifRaw);
        if (typeof parsed !== 'object' || Array.isArray(parsed) || parsed === null) {
          return NextResponse.json({ success: false, error: 'exif must be a JSON object' }, { status: 400 });
        }
        photoExif = parsed;
      } catch {
        return NextResponse.json({ success: false, error: 'exif is not valid JSON' }, { status: 400 });
      }
    }

    if (!file) {
      return NextResponse.json({
        success: false,
        error: 'No file provided'
      }, { status: 400 });
    }

    // ✅ Validate manhole_id is required
    if (!manholeId) {
      return NextResponse.json({
        success: false,
        error: 'manhole_id is required - photos must be linked to a manhole'
      }, { status: 400 });
    }

    const manholeIdInt = parseInt(manholeId as string);
    if (isNaN(manholeIdInt)) {
      return NextResponse.json({
        success: false,
        error: 'Invalid manhole_id - must be a number'
      }, { status: 400 });
    }

    // Validate file type
    if (!file.type.startsWith('image/')) {
      return NextResponse.json({
        success: false,
        error: 'File must be an image'
      }, { status: 400 });
    }

    // ✅ GPS座標の必須チェック
    const lat = latitude ? parseFloat(latitude as string) : undefined;
    const lng = longitude ? parseFloat(longitude as string) : undefined;
    const hasCoordinates = isValidCoordinates(lat, lng);

    // 位置情報なしは、マンホール詳細から蓋を選んだ新しい訪問だけ受け付ける。
    // 印（visit.location_source = 'none'）は shot_location が無いことから DB が付ける
    const acceptWithoutGps = !hasCoordinates && noGpsValue === 'true' && !existingVisitId;

    if (!hasCoordinates && !acceptWithoutGps) {
      return NextResponse.json({
        success: false,
        error: 'GPS coordinates are required - latitude and longitude must be valid numbers'
      }, { status: 400 });
    }

    // ✅ マンホール位置情報を取得
    const { data: manhole, error: manholeError } = await supabase
      .from('manhole')
      .select('id, location')
      .eq('id', manholeIdInt)
      .single();

    // ✅ エラー区分: 見つからない（400） vs DB/権限エラー（500）
    if (manholeError) {
      // PGRST116 = 0行（正常な「見つからない」）
      if (manholeError.code === 'PGRST116') {
        return NextResponse.json({
          success: false,
          error: 'Manhole not found'
        }, { status: 400 });
      } else {
        // その他のエラー（権限、ネットワーク等）。
        // INSERT だけでなくこの照会も PGRST204 / 42501 を返しうるので、
        // ここでも機械可読な code を返さないと事故が GA4 から見えない。
        const code = classifySubmissionError(manholeError);
        console.error(`[ERROR] Manhole lookup failed for ID ${manholeIdInt} [${code}]:`, {
          code: manholeError.code,
          message: manholeError.message
        });
        return NextResponse.json({
          success: false,
          code,
          error: 'Database error occurred'
        }, { status: 500 });
      }
    }

    if (!manhole) {
      return NextResponse.json({
        success: false,
        error: 'Manhole not found'
      }, { status: 400 });
    }

    // ✅ Extract coordinates from PostGIS location field
    const manholeCoords = extractCoordinatesFromWKB(manhole.location);
    if (!manholeCoords) {
      console.error(`[ERROR] Failed to extract coordinates from manhole ${manholeIdInt}:`, {
        location: manhole.location
      });
      return NextResponse.json({
        success: false,
        errorCode: 'MANHOLE_LOCATION_INVALID',
        error: 'マンホールの位置情報が登録されていないか、不正です'
      }, { status: 400 });
    }

    const manholeLatitude = manholeCoords.lat;
    const manholeLongitude = manholeCoords.lng;

    // ✅ マンホール位置との距離チェック（50m以内）。位置情報なしの投稿は確かめる位置が無い。
    // 50m 以内に蓋が無く、投稿者が近くの候補から自分で選んだ投稿（nearby_pick）だけ 300m まで許す
    // 移設された蓋は、移設より前に撮った写真だけ移設前の位置とも測る（RELOCATED_MANHOLE_PREVIOUS_LOCATIONS）
    const distance = hasCoordinates
      ? distanceToManholeKm(lat!, lng!, { id: manholeIdInt, latitude: manholeLatitude, longitude: manholeLongitude }, typeof shotAt === 'string' ? shotAt : null)
      : 0;
    const distanceThreshold = allowedUploadDistanceKm(nearbyPick);
    if (distance > distanceThreshold) {
      const distanceM = Math.round(distance * 1000);
      return NextResponse.json({
        success: false,
        error: `Location too far from manhole - ${distanceM}m away (max ${Math.round(distanceThreshold * 1000)}m allowed)`
      }, { status: 400 });
    }

    // ✅ visit_id指定時: 自分のvisitで、かつ同じマンホールのものだけ許可（R2アップロード前に検証）
    let visitIsPublic = false;
    let visitShotAt: string | null = null;
    let reusedVisitId: string | null = null;
    if (existingVisitId) {
      const { data: existingVisit, error: existingVisitError } = await supabase
        .from('visit')
        .select('id, user_id, manhole_id, is_public, shot_at')
        .eq('id', existingVisitId as string)
        .single();

      if (existingVisitError || !existingVisit ||
          existingVisit.user_id !== userId ||
          existingVisit.manhole_id !== manholeIdInt) {
        return NextResponse.json({
          success: false,
          error: 'Invalid visit_id - visit not found, not yours, or belongs to a different manhole'
        }, { status: 400 });
      }
      reusedVisitId = existingVisit.id;
      visitShotAt = existingVisit.shot_at;
      visitIsPublic = existingVisit.is_public === true;
    }

    // Read file as ArrayBuffer
    const arrayBuffer = await file.arrayBuffer();
    const fileSize = arrayBuffer.byteLength;

    // Generate storage key for R2
    const storageKey = generateStorageKey('original');

    // Upload to R2 storage
    await storage.put(storageKey, arrayBuffer, {
      contentType: file.type,
      cacheControl: 'public, max-age=31536000, immutable',
    });

    // Generate the small variant used by feed thumbnails (/api/photo?size=small).
    // 失敗しても読み側がオリジナルへフォールバックするため、アップロード自体は成功させる。
    // JPEG / PNG / WebP 以外（中身で判定）は sharp に渡さない（src/lib/image-sniff.ts）。投稿は受ける
    const smallKey = deriveSmallKey(storageKey);
    let uploadedThumbnail: string | null = null;
    if (smallKey && !sniffImageFormat(arrayBuffer)) {
      console.warn(`Thumbnail skipped for ${storageKey}: not JPEG/PNG/WebP by content (declared ${file.type})`);
    } else if (smallKey) {
      try {
        const smallBuffer = await sharp(Buffer.from(arrayBuffer))
          .rotate()
          .resize(400, 400, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 70 })
          .toBuffer();
        await storage.put(smallKey, smallBuffer, {
          contentType: 'image/webp',
          cacheControl: 'public, max-age=31536000, immutable',
        });
        uploadedThumbnail = smallKey;
      } catch (thumbError) {
        console.error(`Thumbnail generation failed for ${storageKey}:`, thumbError);
      }
    }

    // Get signed URL for the uploaded file
    const signedUrl = await storage.getSignedUrl(storageKey, 3600); // 1 hour

    // Create visit and image records
    let visitId: string | null = null;
    let imageId: string | null = null;

    try {
      if (reusedVisitId) {
        // ✅ 既存visitに写真を追加（一括投稿の2枚目以降）。visit本体は変更しない
        visitId = reusedVisitId;
      } else {
        // ✅ 強制的にログインユーザーのIDを使用
        // Parse shot_at timestamp properly - convert to Date object for PostgreSQL
        let shotAtDate: Date;
        if (shotAt) {
          shotAtDate = new Date(shotAt as string);
          // Validate date
          if (isNaN(shotAtDate.getTime())) {
            shotAtDate = new Date(); // Fallback to current time
          }
        } else {
          shotAtDate = new Date();
        }

        // 位置情報なしの投稿は shot_location を入れない（DB が location_source = 'none' にする）
        const shotLocationGeom = hasCoordinates ? `POINT(${lng} ${lat})` : null;

        // Create visit record with proper Date type
        const visitInsert: any = {
          user_id: userId,  // ✅ 必ず自分のID
          shot_at: shotAtDate, // Pass Date object, not string
        };

        // Add optional fields only if they exist in schema
        // manhole_id is now required (validated above)
        visitInsert.manhole_id = manholeIdInt;

        if (shotLocationGeom) {
          visitInsert.shot_location = shotLocationGeom;
        }
        if (note) {
          visitInsert.note = note as string;
        }
        if (comment) {
          visitInsert.comment = comment as string;  // 訪問コメント
        }
        // is_public: デフォルトはtrue、明示的にfalseが送られた場合のみfalseにする
        visitInsert.is_public = isPublic === 'false' ? false : true;

        const { data: visitData, error: visitError } = await supabase
          .from('visit')
          .insert(visitInsert)
          // 列を名指しする。引数なしの select() は RETURNING * になり、
          // SELECT を渡していない note（20261012110000）で 42501 になる。
          .select('id, is_public, shot_at')
          .single();

        if (!visitError && visitData) {
          visitId = visitData.id;
          visitShotAt = visitData.shot_at;
          visitIsPublic = visitData.is_public === true;
        } else {
          console.error('Failed to create visit record:', visitError?.message);
          // PostgrestError の code（PGRST204 など）を cause に残す。
          // message だけにすると classifySubmissionError が UNEXPECTED に落ちる。
          throw new Error(`Visit creation failed: ${visitError?.message}`, { cause: visitError });
        }
      }

      // Create photo record with required and optional fields
      const photoInsert: any = {
        visit_id: visitId,
        manhole_id: manholeIdInt, // ✅ 必須: photoは必ずマンホールに紐づく
        storage_key: storageKey,
        is_landscape: isLandscape,
      };

      // Add optional fields if they exist in schema
      if (uploadedThumbnail) photoInsert.thumbnail_320 = uploadedThumbnail;
      if (fileSize) photoInsert.file_size = fileSize;
      if (file.type) photoInsert.content_type = file.type;
      if (file.name) photoInsert.original_name = file.name;
      if (photoExif) photoInsert.exif = photoExif;

      const { data: photoData, error: photoError } = await supabase
        .from('photo')
        // 返す列を明示する。引数なしの .select() は `select=*` になり、
        // anon/authenticated へ GRANT していない exif まで要求するため
        // INSERT の RETURNING が権限エラー(42501)で落ちる。使うのは id だけ。
        .insert(photoInsert)
        .select('id')
        .single();

      if (!photoError && photoData) {
        imageId = photoData.id;
      } else {
        console.error('Photo insert failed:', photoError?.message);
        // 同上。ここを message だけにすると事故時に原因が GA4 へ届かない
        throw new Error(`Photo creation failed: ${photoError?.message}`, { cause: photoError });
      }

    } catch (dbError: any) {
      const code = classifySubmissionError(dbError);
      // 生のDBメッセージはクライアントへ返さない（分類済みの code だけ返す）
      console.error(`Database operation failed [${code}]:`, dbError?.message, dbError);
      return NextResponse.json({
        success: false,
        code,
        error: 'Database operation failed'
      }, { status: 500 });
    }

    let giftUntil: string | null = null;
    // 写真が登録できた新規訪問だけを配布一覧に載せる。配布設定が失敗しても投稿は成功とする。
    if (wantsGift && !reusedVisitId && visitId && isPublic !== 'false' && typeof shotAt === 'string' && canOfferGift(shotAt)) {
      try {
        const { data: profile, error: profileError } = await supabase.rpc('get_own_profile');
        if (profileError) throw profileError;

        const row = profile?.[0];
        if (row?.pokemon_go_friend_open && row.pokemon_go_friend_code && canOfferGift(shotAt)) {
          const until = giftUntilFor(shotAt)?.toISOString();
          if (until) {
            const { data, error } = await supabase
              .from('visit')
              .update({ gift_until: until })
              .eq('id', visitId)
              .eq('user_id', userId)
              .eq('manhole_id', manholeIdInt)
              .eq('is_public', true)
              .is('gift_until', null)
              .select('gift_until')
              .maybeSingle();
            if (error) throw error;
            giftUntil = data?.gift_until ?? null;
          }
        }
      } catch (error) {
        console.warn('Failed to set gift availability after upload:', error);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Image uploaded successfully',
      visit_id: visitId,
      gift_until: giftUntil,
      visit_is_public: visitIsPublic,
      visit_shot_at: visitShotAt,
      image: {
        id: imageId,
        is_landscape: isLandscape,
        filename: file.name,
        content_type: file.type,
        file_size: fileSize,
        storage_key: storageKey,
        uploaded_at: new Date().toISOString(),
        url: signedUrl.url,
        expires_at: signedUrl.expiresAt,
      },
      storage_provider: process.env.STORAGE_PROVIDER || 'r2',
    });

  } catch (error: any) {
    const code = classifySubmissionError(error);
    console.error(`Upload error [${code}]:`, error);
    return NextResponse.json({
      success: false,
      code,
      error: 'Unexpected error during upload'
    }, { status: 500 });
  }
}

/**
 * @swagger
 * /api/image-upload:
 *   get:
 *     summary: 写真一覧を取得
 *     tags: [photos]
 *     parameters:
 *       - in: query
 *         name: key
 *         schema:
 *           type: string
 *         description: ストレージキー（指定した場合は署名付きURLへリダイレクト）
 *       - in: query
 *         name: manhole_id
 *         schema:
 *           type: integer
 *         description: マンホールIDでフィルタ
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
 *         description: オフセット（ページネーション用）
 *     responses:
 *       200:
 *         description: 写真一覧
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 images:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Photo'
 *                 count:
 *                   type: integer
 *                 total:
 *                   type: integer
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = createRouteHandlerClient({ cookies });
    const authUser = await getVerifiedUser(supabase);
    const viewerUserId = authUser?.id ?? null;
    const { searchParams } = new URL(request.url);
    const storageKey = searchParams.get('key');
    const manholeId = searchParams.get('manhole_id');
    const limitParam = searchParams.get('limit');
    const offsetParam = searchParams.get('offset');

    if (storageKey) {
      const { data: photo, error: photoError } = await supabase
        .from('photo')
        .select(`
          storage_key,
          visit:visit_id!inner (
            user_id,
            is_public
          )
        `)
        .eq('storage_key', storageKey)
        .single();

      if (photoError || !photo) {
        return NextResponse.json({
          success: false,
          error: 'Image not found'
        }, { status: 404 });
      }

      const visit = Array.isArray((photo as any).visit) ? (photo as any).visit[0] : (photo as any).visit;
      const canView = visit?.is_public === true || (viewerUserId && visit?.user_id === viewerUserId);

      if (!canView) {
        return NextResponse.json({
          success: false,
          error: 'Image not found'
        }, { status: 404 });
      }

      // Redirect to signed URL for the specific image.
      // is_public は後から変更できるので、/api/photo/[id] と同じ短い寿命を使う。
      const signedUrl = await storage.getSignedUrl(storageKey, PHOTO_SIGNED_URL_TTL_SECONDS);
      return NextResponse.redirect(signedUrl.url);
    } else {
      // Build query based on filters
      // 返す列を明示する。`select=*` は photo の全列に展開され、anon/authenticated へ
      // GRANT していない exif まで要求するため 42501 で落ちる（一覧が全 caller で失敗する）。
      // 画面（蓋の詳細の写真一覧・投稿画面の前のひとこと）が使う列だけを読む。
      // 以前は photo のほぼ全列（storage_key・original_name・sha256・thumbnail_* など）を読んで
      // そのまま返していて、1日 約800回 × 31KB を Supabase から出していた（2026-11-23 の edge_logs）。
      // 画像は /api/photo/{id} が配るので storage_key は要らない。ai_tags は AI の判定タグ（20261004100000）。
      let query = supabase
        .from('photo')
        .select(`
          id,
          manhole_id,
          created_at,
          quality_score,
          quality_eligible,
          is_landscape,
          ai_tags,
          visit:visit_id!inner (
            id,
            user_id,
            shot_at,
            created_at,
            manhole_id,
            comment,
            is_public
          )
        `, { count: 'exact' })
        .order('created_at', { ascending: false });

      if (viewerUserId) {
        query = query.or(`is_public.eq.true,user_id.eq.${viewerUserId}`, { foreignTable: 'visit' });
      } else {
        query = query.eq('visit.is_public', true);
      }

      // Filter by manhole_id if provided
      if (manholeId) {
        query = query.eq('manhole_id', parseInt(manholeId));
      }

      // Apply limit and offset from query parameters
      const limit = limitParam ? parseInt(limitParam) : 100;
      const offset = offsetParam ? parseInt(offsetParam) : 0;

      query = query.limit(limit);
      if (offset > 0) {
        query = query.range(offset, offset + limit - 1);
      }

      const { data: images, error, count } = await query;

      if (error) {
        const code = classifySubmissionError(error);
        console.error(`Failed to fetch images [${code}]:`, error.message, error);
        return NextResponse.json({
          success: false,
          code,
          error: 'Failed to fetch images'
        }, { status: 500 });
      }

      // Attach display_name for each photo's visit user (best-effort)
      const visitUserIds = Array.from(
        new Set(
          (images || [])
            .map((img: any) => img?.visit?.user_id)
            .filter((id: any): id is string => typeof id === 'string' && id.length > 0)
        )
      );

      let displayNameByAuthUid = new Map<string, string | null>();
      let publicUserIdByAuthUid = new Map<string, string | null>();

      if (visitUserIds.length > 0) {
        // public_user_id (app_user.id) は「公開訪問を持つユーザー」限定のRPCで解決する
        // (app_user.id への直接SELECT権限は削除済み)
        const [loadedDisplayNames, publicUserIdsResult] = await Promise.all([
          loadPublicDisplayNameMap(supabase, visitUserIds),
          supabase
            .rpc('get_public_user_ids' as never, { p_auth_uids: visitUserIds } as never)
            .then(
              (result: any) => result,
              (err: any) => ({ data: null, error: err })
            ),
        ]);

        displayNameByAuthUid = loadedDisplayNames;

        if (publicUserIdsResult?.error) {
          // RPC未適用/失敗時もエンドポイント自体は壊さず、public_user_id は null 扱いにする
          console.warn('Failed to load public_user_id via get_public_user_ids RPC:', publicUserIdsResult.error);
        } else {
          ((publicUserIdsResult?.data as any[]) || []).forEach((row: any) => {
            if (row?.auth_uid) {
              publicUserIdByAuthUid.set(row.auth_uid, row.public_user_id ?? null);
            }
          });
        }
      }

      // note（非公開メモ）は visit から select できない。本人の写真の分だけ専用の関数で読む。
      const ownVisitNotes = viewerUserId
        ? await loadOwnVisitNotes(
            supabase,
            (images || [])
              .map((img: any) => img?.visit)
              .filter((v: any) => v?.user_id === viewerUserId)
              .map((v: any) => v.id)
          )
        : new Map<string, string>();

      const enrichedImages = (images || []).map((img: any) => {
        const visit = img?.visit;
        if (visit && typeof visit === 'object' && !Array.isArray(visit)) {
          const displayName = displayNameByAuthUid.get(visit.user_id) ?? null;
          const publicUserId = publicUserIdByAuthUid.get(visit.user_id) ?? null;
          // note は非公開メモ（GPS座標・撮影日時等を含む）のため本人の訪問以外には返さない
          const isOwnVisit = Boolean(viewerUserId && visit.user_id === viewerUserId);
          // user_id（auth UID）は返さない。誰でも読める応答なので、投稿者は public_user_id で指し、
          // 「自分の写真か」はここで判定した is_own で渡す（CLAUDE.md「公開リポジトリに書かないもの」）。
          const { user_id: _authUid, ...visitWithoutUid } = visit;
          return {
            ...img,
            visit: {
              ...visitWithoutUid,
              note: isOwnVisit ? ownVisitNotes.get(visit.id) : undefined,
              is_own: isOwnVisit,
              display_name: displayName,
              public_user_id: publicUserId
            }
          };
        }
        return img;
      });

      return NextResponse.json({
        success: true,
        message: 'Images retrieved successfully',
        images: enrichedImages,
        count: enrichedImages.length,
        total: count || 0,
      });
    }

  } catch (error: any) {
    const code = classifySubmissionError(error);
    console.error(`Failed to get image [${code}]:`, error);
    return NextResponse.json({
      success: false,
      code,
      error: 'Failed to get image'
    }, { status: 500 });
  }
}
