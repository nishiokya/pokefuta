'use client';

import { useState, useCallback, useEffect, useRef, Suspense } from 'react';
import { useDropzone } from 'react-dropzone';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Camera, Upload, MapPin, CheckCircle, AlertCircle, X, Search } from 'lucide-react';
import imageCompression from 'browser-image-compression';
import { Manhole } from '@/types/database';
import { fetchAllManholes } from '@/lib/manhole-list-client';
import { matchesManholeQuery } from '@/lib/manhole-search';
import { manholeDisplayName, manholeHeadingPlace, pokemonText, filterPokemons } from '@/lib/manhole-label';
import { distanceToManholeKm, isValidCoordinates, MAX_DISTANCE_KM } from '@/lib/location';
import { findNearbyPickCandidates, NEARBY_PICK_MAX_KM, type NearbyCandidate } from '@/lib/upload-nearby-candidates';
import { buildAutoVisitNote, extractPhotoMetadata, type PhotoMetadata } from '@/lib/photo-exif';
import { createBrowserClient } from '@/lib/supabase/client';
import { useAnalytics } from '@/lib/hooks/useAnalytics';
import { classifyClientSubmissionError } from '@/lib/analytics/submission-error';
import { useSubmissionFunnel } from '@/lib/hooks/useSubmissionFunnel';
import { pokefutaEvents, type SubmissionBlockReason, type SubmissionStage } from '@/lib/analytics/gtag';
import NextVisitorTipForm from '@/components/visit-tip/NextVisitorTipForm';
import SuggestionChips from '@/components/comments/SuggestionChips';
import { collectVisitComments } from '@/lib/visit-comment-quality';
import { VISIT_COMMENT_MAX_LENGTH } from '@/lib/visit-tip';
import { MISSING_PARKING_MESSAGE, PARKING_SUGGESTION, parseReviewTips } from '@/lib/review-tips';
import { canOfferGift } from '@/lib/visit-gift';
import { pageTitle } from '@/lib/constants';
import UploadTrip from '@/components/UploadTrip';
import { publicUploadPhotoId, photoShareText } from '@/lib/share';
import { tripDay } from '@/lib/trip-day';
import { DESIGN_MANHOLE_SUBMISSION_SUSPENDED } from '@/lib/design-manhole-submission-status';
import { DesignManholeAfterUploadLink } from '@/components/DesignManhole/SubmitCta';
import SubmissionTypeSwitcher from '@/components/SubmissionTypeSwitcher';
import { makeErrorRef, withErrorRef } from '@/lib/error-ref';
import StampPhoto from '@/components/StampPhoto';
import type { CoverPhoto } from '@/lib/manhole-cover-photos';
import { fetchCoverPhotos } from '@/lib/manhole-cover-photos-client';
import { ownVisitsWrite } from '@/lib/own-visits-cache';

/**
 * 蓋一覧の問題をこのタブで既に通知したか。
 * sessionStorage が使えない環境（プライベートブラウズ・ストレージ無効・容量例外）でも
 * 重複抑止が効くようにするためのフォールバック。モジュールスコープなので
 * コンポーネントの再マウントをまたいで残る。
 */
const reportedManholeListProblems = new Set<string>();

/**
 * 投稿フォームの公開設定の引き継ぎ。
 *
 * 以前は Cookie `pokefuta_is_public` に **365日** 焼き付けていた。そのため一度でも
 * 非公開トグルを倒すと、以後1年間すべての投稿が非公開で初期化され続け、本人が
 * 気づく手がかりはフォーム下部の注意書きだけだった。倒した人にだけ溜まる一方なので
 * ラチェットとして効き、非公開比率は 2026-07 の 9% から 2026-09 の週次 68%
 * (171件中116件) まで単調に上がっていた。
 *
 * 引き継ぐ範囲を**そのセッション内だけ**に狭める。1回の投稿作業で複数枚上げるときに
 * 毎回倒し直さずに済むという本来の便益は保ったまま、日をまたいだ焼き付きを断つ。
 */
const IS_PUBLIC_SESSION_KEY = 'pokefuta:is_public';
const LEGACY_IS_PUBLIC_COOKIE = 'pokefuta_is_public';

function readSessionIsPublic(): boolean | null {
  try {
    const raw = sessionStorage.getItem(IS_PUBLIC_SESSION_KEY);
    if (raw === null) return null;
    return raw === 'true';
  } catch {
    // プライベートブラウズ等で読めなければ既定（公開）に任せる
    return null;
  }
}

function writeSessionIsPublic(value: boolean): void {
  try {
    sessionStorage.setItem(IS_PUBLIC_SESSION_KEY, value.toString());
  } catch {
    // 書けなくても投稿自体は続けられる。引き継ぎを諦めるだけ
  }
}

/**
 * 旧 Cookie を消す。**読まずに消す**のが要点で、残しておくと過去に倒した人の
 * 非公開が今後も引き継がれ続け、この修正が既存ユーザーに届かない。
 */
function clearLegacyIsPublicCookie(): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${LEGACY_IS_PUBLIC_COOKIE}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
}

interface UploadedPhoto {
  id: string;
  file: File;
  preview: string;
  metadata: PhotoMetadata;
  matchedManhole?: Manhole;
  uploading: boolean;
  uploaded: boolean;
  isLandscape: boolean;
  uploadedImageId?: string;
  visitIsPublic?: boolean;
  visitShotAt?: string;
  error?: string;
  // valid_no_gps: 位置情報の無い写真を、マンホール詳細から来た蓋（manhole_id）の写真として受け付けた
  // hint_gps_mismatch: マンホール詳細から来たが、写真の位置が 50m 以内の別の蓋を指している（どちらか選ぶまで送れない）
  photoStatus: 'waiting_manhole' | 'invalid_gps' | 'no_nearby_manhole' | 'hint_gps_mismatch' | 'valid' | 'valid_no_gps';
  // 50m 以内に蓋が無いとき、300m 以内の蓋を近い順に（投稿者に選んでもらう）
  nearbyCandidates?: NearbyCandidate<Manhole>[];
  // nearbyCandidates から投稿者が選んだ蓋。サーバーへ nearby_pick を付けて送り、300m まで許してもらう
  nearbyPicked?: boolean;
  // hint_gps_mismatch: マンホール詳細の蓋とは別に、写真の位置から 50m 以内で見つかった蓋
  gpsNearestManhole?: Manhole;
  // マンホール詳細の蓋の写真として、写真の位置情報を使わずに投稿する（古い位置情報が入った写真など）。
  // 緯度経度を送らず no_gps で送るので、位置情報なしの投稿と同じく運営が目で確かめる
  gpsIgnored?: boolean;
}

type GpsJudgement = Pick<UploadedPhoto, 'photoStatus' | 'matchedManhole' | 'nearbyCandidates' | 'gpsNearestManhole' | 'nearbyPicked' | 'gpsIgnored'> & {
  blockReason?: 'no_nearby_manhole' | 'hint_gps_mismatch';
  message?: string;
};

const HINT_MISMATCH_MESSAGE = '写真の位置情報は、開いていた蓋とは別の蓋の近くを指しています。どちらの蓋の写真か選んでください。';

// 位置情報を使わないと決めた写真の、自動メモ用のメタデータ（古い緯度経度をメモに残さない）
const withoutGps = (metadata: PhotoMetadata): PhotoMetadata => ({ ...metadata, latitude: undefined, longitude: undefined });

const NO_NEARBY_MESSAGE = '撮った場所の近くにポケふたが登録されていません。蓋のページの「写真を投稿」から開くと、その蓋の写真として投稿できます。';
const PICK_NEARBY_MESSAGE = '撮った場所の50m以内に蓋がありません。下の候補から、撮った蓋を選んでください。';

interface AlertMessage {
  type: 'error' | 'success' | 'warning';
  message: string;
  id: string;
}

function UploadPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const hintManholeId = searchParams.get('manhole_id') ? Number(searchParams.get('manhole_id')) : null;
  // 日付で出し分けるので、サーバー描画とずれないよう画面ができてから決める
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [manholes, setManholes] = useState<Manhole[]>([]);
  const [hintManhole, setHintManhole] = useState<Manhole | null>(null);
  // Android で撮ってある写真を投稿するときの蓋選び（manhole_id 無しで来たとき）
  const [pickerQuery, setPickerQuery] = useState('');
  // 蓋の丸い写真（/api/manholes/cover-photos）。蓋選びの候補の左と、撮影対象マンホールの右に出す。
  // null は「写真が無い蓋」。取った分は覚えておく
  const [lidCovers, setLidCovers] = useState<Record<string, CoverPhoto | null>>({});
  const [loading, setLoading] = useState(false);
  const [visitNote, setVisitNote] = useState<string>(''); // 個人メモ（非公開）
  const [visitComment, setVisitComment] = useState<string>(''); // 訪問コメント（次に来る人へひとこと）
  // 候補ボタンを使ったか。p_visit_tip_saved の used_suggestion に載せる
  const [usedTipSuggestion, setUsedTipSuggestion] = useState(false);
  // 同じ蓋に前の人が残したひとこと（最新の1件）。何を書けばいいかの手本として見せる
  const [previousTip, setPreviousTip] = useState<string | null>(null);
  // 完了画面で「ひとことを後から残す」ための訪問ID
  // missingParking: 図鑑の口コミの集計で、この蓋にまだ駐車場の情報が無い（投稿完了画面で名指しして頼む）
  const [completedVisit, setCompletedVisit] = useState<{ visitId: string; manholeId?: number; giftStatus: 'published' | 'skipped' | null; missingParking?: boolean } | null>(null);
  const [isPublic, setIsPublic] = useState<boolean>(true); // 公開設定（デフォルト: 公開）
  const [giftPreferenceKey, setGiftPreferenceKey] = useState<string | null>(null);
  const [offerGift, setOfferGift] = useState(false);
  const [alerts, setAlerts] = useState<AlertMessage[]>([]); // アラートメッセージ
  const [isAndroid, setIsAndroid] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const timerRefsRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  // 蓋の一覧の取得に失敗したか。「まだ読込中」と「もう来ない」を区別する
  const manholesLoadFailedRef = useRef(false);
  // 一覧の到着を待っている写真があるか。取得に失敗したときのブロックを
  // entry と photo のどちらで数えるかの判定に使う。
  // loadManholes はマウント時のクロージャなので photos state を読めず、ref で渡す。
  const waitingManholePhotoRef = useRef(false);
  const { track, trackView, trackPhotoUploadStart, trackPhotoUploadComplete, trackVisitRegister, trackSubmissionFailed, trackNavClick, trackSubmissionEntry } = useAnalytics();
  const funnel = useSubmissionFunnel('character');
  // マンホール詳細から来ていない（どの蓋か分からない）ときだけ出る。詳細から来ていれば valid_no_gps で通す
  const missingGpsMessage = isAndroid
    ? '写真に位置情報がありません。撮ってある写真は、下の「撮ってある写真を投稿する」でポケふたを選ぶと投稿できます。'
    : '写真に位置情報がありません。下で、どのポケふたの写真か選ぶと投稿できます。';

  // ✅ タイマークリーンアップ（コンポーネントアンマウント時）
  useEffect(() => {
    return () => {
      timerRefsRef.current.forEach(timerId => clearTimeout(timerId));
      timerRefsRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function loadGiftPreference() {
      const response = await fetch('/api/user/profile', { cache: 'no-store', signal: controller.signal });
      if (!response.ok) return;
      const { profile } = await response.json();
      if (controller.signal.aborted || !profile?.publicUserId || !profile.pokemonGoFriendOpen || !profile.pokemonGoFriendCode) return;
      const key = `pokefuta:upload-gift:${profile.publicUserId}`;
      try {
        setOfferGift(localStorage.getItem(key) === 'true');
      } catch {
        // ストレージが使えなくても、この投稿での選択はできる。
      }
      setGiftPreferenceKey(key);
    }
    void loadGiftPreference().catch(() => {});
    return () => controller.abort();
  }, []);

  // ✅ アラートを追加する関数（crypto.randomUUID()で衝突回避）
  const addAlert = useCallback((type: 'error' | 'success' | 'warning', message: string) => {
    const id = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
    
    setAlerts(prev => [...prev, { type, message, id }]);
    
    // 5秒後に自動削除（タイマーID保持）
    const timerId = setTimeout(() => {
      setAlerts(prev => prev.filter(alert => alert.id !== id));
      timerRefsRef.current.delete(id);
    }, 5000);
    
    timerRefsRef.current.set(id, timerId);
  }, []);

  // ✅ アラートを削除する関数
  const removeAlert = useCallback((id: string) => {
    setAlerts(prev => prev.filter(alert => alert.id !== id));
    // タイマークリア
    const timerId = timerRefsRef.current.get(id);
    if (timerId) {
      clearTimeout(timerId);
      timerRefsRef.current.delete(id);
    }
  }, []);

  useEffect(() => {
    setIsAndroid(/Android/i.test(navigator.userAgent));
    // iPadOS は Mac の UA を名乗るのでタッチ点数で見分ける
    setIsIOS(
      /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
    );

    // ページタイトル設定
    document.title = pageTitle('ポケふたを投稿');

    // ✅ GA: ページビュー追跡
    (async () => {
      try {
        const supabase = createBrowserClient();
        const { data: { session } } = await supabase.auth.getSession();
        trackView('/upload', '写真登録', 'upload', Boolean(session?.user));
      } catch {
        trackView('/upload', '写真登録', 'upload', true); // middleware が認証を保証
      }
    })();

    // 投稿ファネルの起点。導線のクリックではなく画面到達を分母にする（到達は100%取れる）
    funnel.start();

    loadManholes();
    // 公開設定はこのセッション内だけ引き継ぐ。旧 Cookie は読まずに捨てる
    clearLegacyIsPublicCookie();
    const savedIsPublic = readSessionIsPublic();
    if (savedIsPublic !== null) {
      setIsPublic(savedIsPublic);
    }
  }, []);

  /**
   * 蓋の一覧が不完全なことを通知する。
   *
   * API は limit 未指定なら全件返すので、通常ここは発火しない。
   * それでも残すのは、将来また上限が入ったり、スナップショット側が壊れたときに、
   * 黙って壊れないようにするため。切り捨てられた蓋の場所では、利用者に
   * 「50m以内にマンホールが見つかりません」としか出ないまま永久に投稿できない。
   *
   * 恒常的な状態なので、毎回のページ表示で送るとアクセス数に比例して監視を占有する。
   * セッション内で1回に抑え、代わりに件数を載せて規模が分かるようにする。
   */
  const reportManholeListProblem = (loaded: number, rawTotal: unknown) => {
    const total =
      typeof rawTotal === 'number' && Number.isFinite(rawTotal) ? rawTotal : null;

    // total が無い／取得件数より小さいのはデータ契約違反。切り捨てを判定できない＝
    // 見逃す側に倒れるので、正常扱いにせず別のコードで通知する。
    const errorCode =
      total === null || total < loaded
        ? 'manhole_list_total_invalid'
        : total > loaded
          ? 'manhole_list_truncated'
          : null;
    if (!errorCode) return;

    // メモリ側を先に見る。sessionStorage が使えない環境でも「1回だけ」を守る。
    if (reportedManholeListProblems.has(errorCode)) return;
    reportedManholeListProblems.add(errorCode);

    const dedupeKey = `pokefuta:${errorCode}`;
    try {
      if (sessionStorage.getItem(dedupeKey)) return;
      sessionStorage.setItem(dedupeKey, '1');
    } catch {
      // 使えなければメモリ側の抑止だけで進む
    }

    console.error(
      `Manhole list problem [${errorCode}]: loaded=${loaded} total=${rawTotal}. ` +
      '一部の蓋が候補に載らず、投稿できない利用者が出る。APIの上限撤廃か分割取得へ移行すること。'
    );
    track('p_app_error', {
      error_code: errorCode,
      error_type: 'data_contract',
      // 発生箇所は surface で表す（error_type は種別であって場所ではない）
      surface: 'upload_manhole_list',
      manhole_loaded: loaded,
      manhole_total: total ?? undefined,
    });
  };

  /**
   * 蓋の一覧が取れなかったことを、**行き止まりになった位置**で数える。
   *
   * 一覧が届く前に写真を選ぶとその写真は waiting_manhole になり、取得が失敗すれば
   * そこが実際の行き止まりになる。ここを常に 'entry' で送ると、回線の速さだけで
   * 同じ利用者が entry と photo に割れ、位置の軸が読めなくなる
   * （写真を選んだ後に失敗を知る人は onDrop 側では拾えない — あちらは
   *   「失敗済みと判ってから写真を選んだ人」の経路）。
   *
   * 位置はリテラルで分岐させる。`tools/check-ga4-contract.js` が第2引数を
   * 台帳の値と突き合わせるので、三項演算子で畳むと検査が効かなくなる。
   */
  const reportManholesUnavailable = () => {
    manholesLoadFailedRef.current = true;
    if (waitingManholePhotoRef.current) {
      funnel.blocked('manholes_unavailable', 'photo');
      return;
    }
    funnel.blocked('manholes_unavailable', 'entry');
  };

  const loadManholes = async () => {
    try {
      // 全件を読む（静的スナップショット → 取れなければ /api/manholes）。
      // 件数を絞ると、蓋がその数を超えたとき古い id の蓋が候補から
      // 黙って消え、そこへ行った人に「50m以内にマンホールが見つかりません」
      // としか出なくなる。念のため切り捨てを検知するのが下の report。
      const data = await fetchAllManholes();
      if (data) {
        const list = data.manholes as unknown as Manhole[];
        setManholes(list);
        reportManholeListProblem(list.length, data.total);
        return;
      }
      // 蓋の一覧が無いと写真は永遠に waiting_manhole のままで、UIには何も出ない。
      // 画面上は静かなので、ここで数えないと存在に気づけない。
      console.error('Failed to load manholes: static snapshot and /api/manholes both failed');
      reportManholesUnavailable();
    } catch (error) {
      console.error('Failed to load manholes:', error);
      reportManholesUnavailable();
    }
  };

  // 一覧の到着を待っている写真の有無を ref に写す。loadManholes の失敗は非同期に
  // 起きるので、そのときの最新値を読めればよい（render を挟むこの経路で足りる）。
  useEffect(() => {
    waitingManholePhotoRef.current = photos.some(photo => photo.photoStatus === 'waiting_manhole');
  }, [photos]);

  // ✅ manholes ロード完了時に既存 photos の matchedManhole/error を再評価
  useEffect(() => {
    if (manholes.length === 0 || photos.length === 0) return;
    if (!photos.some(photo => photo.photoStatus === 'waiting_manhole')) return;

    // 蓋の一覧が届く前に写真を選ぶと waiting_manhole になり、ここで初めて可否が決まる。
    // 回線が遅いほど通る経路なので、ここで数えないと onDrop 側の分だけが計上され、
    // 「離脱理由なしで止まっている人」として見える。
    const blockReasons: { reason: SubmissionBlockReason; ref: string }[] = [];

    const reevaluate = (photo: UploadedPhoto): UploadedPhoto => {
      if (photo.photoStatus !== 'waiting_manhole') return photo;

      if (!isValidCoordinates(photo.metadata.latitude, photo.metadata.longitude)) {
        const hint = findHintManhole();
        if (hint) {
          return { ...photo, photoStatus: 'valid_no_gps', matchedManhole: hint, error: undefined };
        }
        const ref = makeErrorRef('invalid_gps');
        blockReasons.push({ reason: 'invalid_gps', ref });
        return {
          ...photo,
          photoStatus: 'invalid_gps',
          error: withErrorRef(missingGpsMessage, ref)
        };
      }

      const { blockReason, message, ...judged } = judgeByGps(
        photo.metadata.latitude as number,
        photo.metadata.longitude as number,
        photo.metadata.datetime
      );
      if (!blockReason) return { ...photo, ...judged, error: undefined };
      const ref = makeErrorRef(blockReason);
      blockReasons.push({ reason: blockReason, ref });
      return { ...photo, ...judged, error: withErrorRef(message as string, ref) };
    };

    // 判定は updater の外で行う。setPhotos の更新関数は StrictMode で
    // 2回呼ばれうるので、その中でイベントを送ると二重に数える。
    const reevaluated = photos.map(reevaluate);
    setPhotos(reevaluated);
    // 位置情報を使わないと決まった写真は、自動メモから緯度経度を外す
    const ignored = reevaluated.find(photo => photo.gpsIgnored);
    // 一覧を待つ間に利用者がメモを書き換えていたら触らない（自動メモのままのときだけ差し替える）
    if (ignored) {
      const waitingNote = buildAutoVisitNote(ignored.metadata, undefined);
      const nextNote = buildAutoVisitNote(withoutGps(ignored.metadata), ignored.matchedManhole);
      setVisitNote(prev => (prev === waitingNote ? nextNote : prev));
    }
    blockReasons.forEach(({ reason, ref }) => funnel.blocked(reason, 'photo', undefined, ref));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAndroid, manholes]);

  const extractMetadata = extractPhotoMetadata;

  // 一覧の到着時と、蓋選びで ?manhole_id= が変わったときに引き直す
  useEffect(() => {
    setHintManhole(hintManholeId ? manholes.find(m => m.id === hintManholeId) ?? null : null);
  }, [hintManholeId, manholes]);

  // 位置情報の無い写真を選んだあとで、案内どおりに蓋を選んだとき。
  // ?manhole_id= に切り替わっても写真はそのまま残るので、その写真をこの蓋の写真として受け付け直す
  // （再評価の effect は waiting_manhole しか見ないので、ここでやらないと投稿ボタンが押せないまま）。
  // photos も見るのは、写真の解析中に蓋を選ぶと、解析が古い manhole_id のまま invalid_gps を
  // 後から置くため。受け付け直したあとは invalid_gps が残らないので、繰り返し走ることはない
  useEffect(() => {
    if (!hintManhole) return;
    if (!photos.some(photo => photo.photoStatus === 'invalid_gps')) return;
    const next = photos.map(photo => photo.photoStatus === 'invalid_gps'
      ? { ...photo, photoStatus: 'valid_no_gps' as const, matchedManhole: hintManhole, error: undefined }
      : photo);
    setPhotos(next);
    funnel.unblocked();
    if (next[0]) setVisitNote(buildAutoVisitNote(next[0].metadata, hintManhole));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hintManhole, photos]);

  // マンホール詳細から来た蓋（?manhole_id=）。一覧が届く前は undefined。
  // hintManhole の state は一覧の到着と同じ回で入るので、コールバックの中では一覧から引き直す
  const findHintManhole = useCallback((): Manhole | undefined => {
    if (!hintManholeId) return undefined;
    return manholes.find(m => m.id === hintManholeId);
  }, [hintManholeId, manholes]);

  const findNearestManhole = useCallback((lat: number, lng: number, shotAt?: string): Manhole | undefined => {
    if (!manholes.length) return undefined;

    let nearest: Manhole | undefined;
    let minDistance = Infinity;

    manholes.forEach(manhole => {
      if (manhole.latitude != null && manhole.longitude != null) {
        // 移設された蓋は、移設より前に撮った写真だけ移設前の位置とも測る
        const distance = distanceToManholeKm(lat, lng, { id: manhole.id, latitude: manhole.latitude, longitude: manhole.longitude }, shotAt);
        if (distance < minDistance && distance <= MAX_DISTANCE_KM) { // 50m以内
          minDistance = distance;
          nearest = manhole;
        }
      }
    });

    return nearest;
  }, [manholes]);

  // 位置情報のある写真の判定で止まったことを記録する（GA4 の契約検査が理由を文字列で探すので、分けて書く）
  const blockGpsJudgement = (reason: NonNullable<GpsJudgement['blockReason']>): string =>
    reason === 'hint_gps_mismatch'
      ? funnel.blocked('hint_gps_mismatch', 'photo')
      : funnel.blocked('no_nearby_manhole', 'photo');

  // 位置情報のある写真の判定。マンホール詳細から来ていて、写真の位置が 50m 以内の別の蓋を指すときは
  // 勝手にそちらへ投稿せず、どちらの蓋か選んでもらう（古い位置情報が入った写真で別の蓋に投稿されないように）
  const judgeByGps = useCallback((lat: number, lng: number, shotAt?: string): GpsJudgement => {
    const nearest = findNearestManhole(lat, lng, shotAt);
    const hint = findHintManhole();
    if (nearest && hint && nearest.id !== hint.id) {
      return {
        photoStatus: 'hint_gps_mismatch',
        matchedManhole: undefined,
        gpsNearestManhole: nearest,
        blockReason: 'hint_gps_mismatch',
        message: HINT_MISMATCH_MESSAGE,
      };
    }
    if (nearest) return { photoStatus: 'valid', matchedManhole: nearest, nearbyPicked: false, gpsIgnored: false };
    const nearbyCandidates = findNearbyPickCandidates(lat, lng, manholes);
    if (hint) {
      // マンホール詳細から来ていて、50m 以内に別の蓋も無い。選ばせずにその蓋の写真として受け付ける。
      // 300m 以内なら位置情報付き（nearby_pick）、それより遠ければ位置情報を使わず運営が目で確かめる
      // 候補の一覧は件数を絞っているので、一覧に入っているかでなく距離で決める
      const hintWithinPick = hint.latitude != null && hint.longitude != null &&
        distanceToManholeKm(lat, lng, { id: hint.id, latitude: hint.latitude, longitude: hint.longitude }, shotAt) <= NEARBY_PICK_MAX_KM;
      return hintWithinPick
        ? { photoStatus: 'valid', matchedManhole: hint, nearbyPicked: true, gpsIgnored: false }
        : { photoStatus: 'valid_no_gps', matchedManhole: hint, nearbyPicked: false, gpsIgnored: true };
    }
    return {
      photoStatus: 'no_nearby_manhole',
      matchedManhole: undefined,
      nearbyCandidates,
      blockReason: 'no_nearby_manhole',
      message: nearbyCandidates.length ? PICK_NEARBY_MESSAGE : NO_NEARBY_MESSAGE,
    };
  }, [findNearestManhole, findHintManhole, manholes]);

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    // 1枚のみ: 新しく選んだ写真で置き換える（/design-manholes/new と同じ挙動）
    const file = acceptedFiles[0];
    if (!file) return;

    setLoading(true);

    // 既存の選択は破棄（プレビューURLの解放は useEffect クリーンアップが行う）
    setPhotos([]);

    // カメラ導線が立てた 'camera' を1回だけ消費する（次の写真へ持ち越さない）。
    // await より前に取ること。後ろに置くと、写真を続けて選んだとき解析の
    // 終了順に依存して、別の写真が 'camera' を横取りする。
    const photoSource = funnel.consumePhotoSource();

    const id = Math.random().toString(36).substring(2, 11);
    const preview = URL.createObjectURL(file);
    const metadata = await extractMetadata(file);

    const hasGps = isValidCoordinates(metadata.latitude, metadata.longitude);
    funnel.photoSelected({
      photo_source: photoSource,
      has_gps: hasGps,
      has_exif_datetime: !!metadata.datetime,
    });

    let matchedManhole: Manhole | undefined;
    let distanceError: string | undefined;
    let photoStatus: UploadedPhoto['photoStatus'];
    let nearbyCandidates: NearbyCandidate<Manhole>[] | undefined;
    let gpsNearestManhole: Manhole | undefined;
    let nearbyPicked = false;
    let gpsIgnored = false;

    const hint = findHintManhole();
    if (!isValidCoordinates(metadata.latitude, metadata.longitude) && hint) {
      // マンホール詳細から来ていれば、位置情報が無くてもその蓋の写真として受け付ける。
      // 投稿は visit.location_source = 'none' になり、運営が目で確かめる
      matchedManhole = hint;
      photoStatus = 'valid_no_gps';
    } else if (!isValidCoordinates(metadata.latitude, metadata.longitude) && hintManholeId && manholes.length === 0) {
      // 詳細から来たが蓋の一覧がまだ。届いたら再評価で valid_no_gps になる
      distanceError = 'マンホール情報をロード中です。少々お待ちください。';
      photoStatus = 'waiting_manhole';
      if (manholesLoadFailedRef.current) {
        funnel.blocked('manholes_unavailable', 'photo');
      }
    } else if (!isValidCoordinates(metadata.latitude, metadata.longitude)) {
      photoStatus = 'invalid_gps';
      distanceError = withErrorRef(missingGpsMessage, funnel.blocked('invalid_gps', 'photo'));
    } else if (manholes.length > 0) { // マンホール一覧が利用可能な場合のみ判定
      // isValidCoordinates が true の場合、lat/lng は有効な数値
      const judged = judgeByGps(metadata.latitude as number, metadata.longitude as number, metadata.datetime);
      photoStatus = judged.photoStatus;
      matchedManhole = judged.matchedManhole;
      nearbyCandidates = judged.nearbyCandidates;
      gpsNearestManhole = judged.gpsNearestManhole;
      nearbyPicked = !!judged.nearbyPicked;
      gpsIgnored = !!judged.gpsIgnored;
      if (judged.blockReason) {
        distanceError = withErrorRef(judged.message as string, blockGpsJudgement(judged.blockReason));
      }
    } else {
      distanceError = 'マンホール情報をロード中です。少々お待ちください。';
      photoStatus = 'waiting_manhole';
      // 一覧の取得に失敗済みなら、この写真はもう判定されない＝ここが実際の行き止まり。
      // photoSelected が直前に block_reason を消しているので、記録し直さないと
      // 「理由なしで止まっている人」に見える。
      if (manholesLoadFailedRef.current) {
        funnel.blocked('manholes_unavailable', 'photo');
      }
    }

    setPhotos([{
      id,
      file,
      preview,
      metadata,
      matchedManhole,
      uploading: false,
      uploaded: false,
      isLandscape: false,
      error: distanceError,
      photoStatus,
      nearbyCandidates,
      gpsNearestManhole,
      nearbyPicked,
      gpsIgnored
    }]);

    // 写真を差し替えたとき前の写真の自動メモが残らないよう、空でも毎回更新する
    setVisitNote(buildAutoVisitNote(gpsIgnored ? withoutGps(metadata) : metadata, matchedManhole));

    setLoading(false);
  }, [isAndroid, manholes, findHintManhole, hintManholeId, judgeByGps]);

  // 送信中の写真。差し替えを止める判定と、二重送信の防止に使う
  const isUploading = photos.some(photo => photo.uploading);

  const { getRootProps, getInputProps, isDragActive, open: openPhotoPicker } = useDropzone({
    onDrop,
    accept: {
      'image/*': ['.jpeg', '.jpg', '.png', '.heic', '.heif']
    },
    maxFiles: 1,
    multiple: false,
    // Android 10以降では、端末内の既存写真をブラウザへ渡す際にGPS EXIFが
    // 除去される。枠のタップはカメラにし、端末の写真はマンホール詳細から来たときだけ
    // 「端末の写真から選ぶ」ボタン（openPhotoPicker）で開く（位置情報なしで受け付けられるのはそのときだけ）。
    noClick: isAndroid,
    noDrag: isAndroid,
    noKeyboard: isAndroid,
    // 送信中の差し替えを禁じる。許すと in-flight の送信が UI から消えたまま完了し、
    // 計測も「いま画面にある別の写真」の属性で上書きされる
    disabled: isUploading
  });

  const uploadPhoto = async (photoId: string): Promise<void> => {
    const photo = photos.find(p => p.id === photoId);
    if (!photo) return;

    const notify = (type: 'error' | 'success', message: string) => {
      addAlert(type, message);
    };

    // 以下3つは canSubmit（photoStatus === 'valid'）を通った後の防御的な再チェックなので、
    // 通常は到達しない。GA4 上でここが非ゼロなら onDrop 側の判定に穴がある。

    // ✅ GPS座標の必須チェック（マンホール詳細から来た位置情報なしの写真は除く）
    if (photo.photoStatus !== 'valid_no_gps' &&
        !isValidCoordinates(photo.metadata.latitude, photo.metadata.longitude)) {
      const errorRef = makeErrorRef('invalid_gps');
      const errorMsg = withErrorRef(missingGpsMessage, errorRef);
      setPhotos(prev => prev.map(p =>
        p.id === photoId ? {
          ...p,
          error: errorMsg
        } : p
      ));
      notify('error', errorMsg);
      funnel.blocked('invalid_gps', 'presend', undefined, errorRef);
      return;
    }

    // ✅ マンホールが選択されているかチェック
    if (!photo.matchedManhole) {
      const errorRef = makeErrorRef('no_nearby_manhole');
      const errorMsg = withErrorRef('マンホールが見つかりません。別の写真を試してください。', errorRef);
      setPhotos(prev => prev.map(p =>
        p.id === photoId ? {
          ...p,
          error: errorMsg
        } : p
      ));
      notify('error', errorMsg);
      funnel.blocked('no_nearby_manhole', 'presend', undefined, errorRef);
      return;
    }

    // ✅ マンホール位置との距離チェック（50m以内）
    if (
      photo.matchedManhole.latitude == null ||
      photo.matchedManhole.longitude == null
    ) {
      const errorRef = makeErrorRef('manhole_location_missing');
      const errorMsg = withErrorRef('マンホール位置情報が見つかりません。別の写真を試してください。', errorRef);
      setPhotos(prev => prev.map(p =>
        p.id === photoId ? {
          ...p,
          error: errorMsg
        } : p
      ));
      notify('error', errorMsg);
      funnel.blocked('manhole_location_missing', 'presend', undefined, errorRef);
      return;
    }

    // 位置情報なしの投稿（位置情報を使わないと選んだものを含む）は、確かめる位置が無い
    // 移設された蓋は移設前の位置とも測る（サーバーと同じ）
    const distance = photo.photoStatus === 'valid_no_gps' ? 0 : distanceToManholeKm(
      photo.metadata.latitude as number,
      photo.metadata.longitude as number,
      { id: photo.matchedManhole.id, latitude: photo.matchedManhole.latitude, longitude: photo.matchedManhole.longitude },
      photo.metadata.datetime
    );

    const maxDistanceKm = photo.nearbyPicked ? NEARBY_PICK_MAX_KM : MAX_DISTANCE_KM;
    if (distance > maxDistanceKm) {
      const distanceM = Math.round(distance * 1000);
      const errorRef = makeErrorRef('too_far');
      const errorMsg = withErrorRef(`マンホール位置から${distanceM}m離れています。${Math.round(maxDistanceKm * 1000)}m以内で撮影した写真を登録してください。`, errorRef);
      setPhotos(prev => prev.map(p =>
        p.id === photoId ? {
          ...p,
          error: errorMsg
        } : p
      ));
      notify('error', errorMsg);
      funnel.blocked('too_far', 'presend', undefined, errorRef);
      return;
    }

    setPhotos(prev => prev.map(p =>
      p.id === photoId ? { ...p, uploading: true, error: undefined } : p
    ));

    // 失敗イベントに載せる。catch まで持ち越したいので try の外で宣言する
    let failureStage: SubmissionStage = 'compress';
    let responseStatus: number | undefined;
    let responseCode: string | undefined;
    // 送信中に写真を差し替えられても、この送信の属性で送る（refを直接読まない）
    const submittedPhotoSource = funnel.photoSource();
    // 送信の直後に確定する。それまでは「まだ送っていない」を表す 0
    let submittedAttemptNo = 0;
    // 送信できずに止まった（＝障害ではない）ケースを区別する。/design-manholes/new と揃える
    let blockedBeforeSubmit = false;

    try {
      const uploadStartTime = Date.now();

      // Compress image
      let compressedFile: File;
      try {
        compressedFile = await imageCompression(photo.file, {
          maxSizeMB: 2,
          maxWidthOrHeight: 1920,
          useWebWorker: true
        });
      } catch (compressionError) {
        // サーバー障害ではなく写真側の問題。デザインふたと同じく離脱として数える。
        // ここを失敗に混ぜると運用上の失敗件数が水増しされ、
        // block_reason:'unsupported_format' がキャラふた側で永久にゼロになる。
        blockedBeforeSubmit = true;
        const errorRef = funnel.blocked('unsupported_format', 'presend');
        throw new Error(withErrorRef('この画像形式は変換できませんでした。JPEG画像でお試しください', errorRef), {
          cause: compressionError,
        });
      }

      funnel.submitting();
      // この送信の番号をここで確定させる。応答時に読み直すと、間に別の送信が
      // 始まっていた場合に、先行リクエストの終端へ後続試行の番号が付く
      submittedAttemptNo = funnel.attemptNo();
      trackPhotoUploadStart({
        submission_kind: 'character',
        is_logged_in: true,
        photo_source: submittedPhotoSource,
        attempt_no: submittedAttemptNo,
      });

      // Prepare form data for upload
      const formData = new FormData();
      formData.append('file', compressedFile);
      formData.append('is_landscape', String(photo.isLandscape));

      // Add manhole ID if matched
      if (photo.matchedManhole) {
        formData.append('manhole_id', photo.matchedManhole.id.toString());
      }

      // Add visit metadata
      const shotAt = photo.metadata.datetime || new Date().toISOString();
      formData.append('shot_at', shotAt);

      // Add location data if available (0も有効値なのでisValidCoordinatesで判定)
      if (!photo.gpsIgnored && isValidCoordinates(photo.metadata.latitude, photo.metadata.longitude)) {
        formData.append('latitude', String(photo.metadata.latitude));
        formData.append('longitude', String(photo.metadata.longitude));
        if (photo.nearbyPicked) {
          // 50m 以内に蓋が無く、近くの候補から選んだ蓋。API はこれが無いと 50m を超える投稿を断る
          formData.append('nearby_pick', 'true');
        }
      } else if (photo.photoStatus === 'valid_no_gps') {
        // 位置情報なしで、マンホール詳細の蓋に投稿する（API はこれが無いと位置情報必須で返す）
        formData.append('no_gps', 'true');
      }

      // Add note (個人メモ) if provided
      if (visitNote.trim()) {
        formData.append('note', visitNote.trim());
      }

      // Add comment if provided
      if (visitComment.trim()) {
        formData.append('comment', visitComment.trim());
      }

      // Add is_public setting
      formData.append('is_public', isPublic.toString());
      const wantsGift = Boolean(giftPreferenceKey && offerGift && isPublic && canOfferGift(shotAt));
      if (wantsGift) formData.append('gift', 'true');

      if (photo.metadata.exifPayload) {
        // 位置情報を使わないと選んだ印を、運営の確認用に残す（exif は公開しない列）
        const exifPayload = photo.gpsIgnored
          ? { ...photo.metadata.exifPayload, judge: { ...photo.metadata.exifPayload.judge, gps_ignored: true } }
          : photo.metadata.exifPayload;
        formData.append('exif', JSON.stringify(exifPayload));
      }

      // Upload to binary storage API
      failureStage = 'upload';
      const uploadResponse = await ownVisitsWrite(fetch('/api/image-upload', {
        method: 'POST',
        body: formData
      }));
      responseStatus = uploadResponse.status;

      // サーバーが応答した後の失敗はこちら。API が返す code をそのまま GA4 へ載せる
      failureStage = 'persist';
      const uploadResult = await uploadResponse.json();
      responseCode = typeof uploadResult?.code === 'string' ? uploadResult.code : undefined;

      if (!uploadResult.success) {
        throw new Error(uploadResult.error || 'Upload failed');
      }

      funnel.completed();
      trackPhotoUploadComplete({
        submission_kind: 'character',
        manhole_id: photo.matchedManhole?.id,
        prefecture: photo.matchedManhole?.prefecture,
        is_logged_in: true,
        photo_source: submittedPhotoSource,
        attempt_no: submittedAttemptNo,
        upload_duration_ms: Date.now() - uploadStartTime,
        has_location: isValidCoordinates(photo.metadata.latitude, photo.metadata.longitude),
        // 利用者が書いた「ひとこと」。visitNote は onDrop が EXIF から自動生成するので、
        // そちらを見ると常に true になり、デザインふたの description と並べられない
        has_note: !!visitComment.trim(),
        is_public: uploadResult.visit_is_public === true,
      });
      // 訪問記録ができたこと。完了の計測は p_photo_upload_complete が正なので、
      // 同じパラメータを並べず訪問記録固有のものに絞る（完了数が二重に見えるのを避ける）
      trackVisitRegister({
        manhole_id: photo.matchedManhole?.id,
        prefecture: photo.matchedManhole?.prefecture,
        is_public: uploadResult.visit_is_public === true,
        is_logged_in: true,
      });

      // 投稿時にひとことを書いた分。完了画面・蓋の詳細から後で書いた分と同じイベントで数える
      // （p_visit_tip_saved はキーイベント。surface で書き込み口を見分ける）
      if (visitComment.trim()) {
        pokefutaEvents.visitTipSaved({
          surface: 'upload_form',
          manhole_id: photo.matchedManhole?.id,
          used_suggestion: usedTipSuggestion,
        });
      }
      if (typeof uploadResult.visit_id === 'string') {
        setCompletedVisit({
          visitId: uploadResult.visit_id,
          manholeId: photo.matchedManhole?.id,
          giftStatus: wantsGift ? (uploadResult.gift_until ? 'published' : 'skipped') : null,
          missingParking: parseReviewTips(photo.matchedManhole)?.missing === 'parking',
        });
      }

      setPhotos(prev => prev.map(p =>
        p.id === photoId ? {
          ...p,
          uploading: false,
          uploaded: true,
          visitShotAt: uploadResult.visit_shot_at,
          visitIsPublic: !!publicUploadPhotoId(uploadResult),
          uploadedImageId: uploadResult.image.id
        } : p
      ));
      // 成功時は完了画面に切り替わるためアラートは出さない
    } catch (error: any) {
      console.error('Upload failed:', error);

      // API が code を返さなかったとき（ネットワーク断など）のための分類。
      // サーバーが答えた場合は responseCode の方が正確なので、そちらを error_code に使う。
      // ここで p_app_error を別に送らない — 同じ失敗が p_submission_failed と
      // 二重に数えられ、障害の規模が2倍に見えていた（デザインふた側は送っていない）。
      const errorType = classifyClientSubmissionError(error, responseStatus);
      // 圧縮で止まった場合は blocked のコードが既に文言に入っている
      const errorRef = blockedBeforeSubmit ? undefined : makeErrorRef(errorType);

      // 圧縮できずに止まった場合は既に blocked として数えている。
      // ここで失敗にも数えると二重になり、障害の件数が水増しされる。
      if (!blockedBeforeSubmit) {
        funnel.failed();
        trackSubmissionFailed({
          submission_kind: 'character',
          stage: failureStage,
          status_code: responseStatus,
          error_code: responseCode,
          error_type: errorType,
          photo_source: submittedPhotoSource,
          attempt_no: submittedAttemptNo,
          error_ref: errorRef,
        });
      }

      const baseErrorMsg = error?.message || 'アップロードに失敗しました';
      const errorMsg = errorRef ? withErrorRef(baseErrorMsg, errorRef) : baseErrorMsg;
      setPhotos(prev => prev.map(p =>
        p.id === photoId ? {
          ...p,
          uploading: false,
          error: errorMsg
        } : p
      ));
      notify('error', `登録失敗: ${errorMsg}`);
      return;
    }
  };

  const handleSubmit = async () => {
    const target = photos.find(p => !p.uploaded && !p.uploading);
    if (target) await uploadPhoto(target.id);
  };

  const captureFromCamera = () => {
    // カメラ入力用のinput要素を作成してトリガー
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.capture = 'environment'; // 背面カメラを優先

    input.onchange = async (e) => {
      const target = e.target as HTMLInputElement;
      if (target.files && target.files.length > 0) {
        // その場で撮った写真はEXIFにGPSが乗る。ライブラリ経由との離脱差を見るため印を付ける
        funnel.setPhotoSource('camera');
        await onDrop(Array.from(target.files));
      }
    };

    input.click();
  };

  // 1枚のみ投稿なので先頭が選択中の写真
  const selectedPhoto = photos[0];
  const selectedShotAt = selectedPhoto?.metadata.datetime;
  const giftDateEligible = !selectedShotAt || canOfferGift(selectedShotAt);

  // Android の蓋選びの候補（全件でも約480枚なので毎回絞ってよい）
  const pickerHits = pickerQuery.trim() ? manholes.filter(m => matchesManholeQuery(m, pickerQuery)) : [];
  const pickerShown = pickerHits.slice(0, 30);
  const coverIds = [
    ...(hintManholeId && Number.isSafeInteger(hintManholeId) && hintManholeId > 0 ? [hintManholeId] : []),
    ...pickerShown.map(m => m.id),
    ...(selectedPhoto?.nearbyCandidates ?? []).map(c => c.manhole.id),
    ...(selectedPhoto?.gpsNearestManhole ? [selectedPhoto.gpsNearestManhole.id] : []),
  ];
  const coverMissingIds = coverIds.filter(id => !(String(id) in lidCovers)).join(',');
  // 撮影対象マンホールの絵柄。風景しか無い蓋は蓋が写っていないので見比べに使えない
  const hintCover = hintManhole ? lidCovers[String(hintManhole.id)] : null;
  const hintLidCover = hintCover && !hintCover.is_landscape ? hintCover : null;
  useEffect(() => {
    if (!coverMissingIds) return;
    // 打っている途中の候補まで取らないよう、手が止まってから取る。失敗したら写真なしの丸のまま
    // （撮影対象マンホールの1枚も同じ取り方でよい。0.3 秒遅れるだけ）
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { photos, failedIds } = await fetchCoverPhotos(coverMissingIds.split(',').map(Number), { signal: controller.signal });
        setLidCovers(prev => {
          const next = { ...prev };
          // 取れなかった蓋は「写真なし」と確定させない（次に候補が変わったときに取り直す）
          for (const id of coverMissingIds.split(',')) {
            if (!failedIds.has(id)) next[id] = photos[id] ?? null;
          }
          return next;
        });
      } catch (error) {
        if (!controller.signal.aborted) console.error('Failed to load lid cover photos:', error);
      }
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [coverMissingIds]);

  // 蓋が決まったら、前の人のひとことを1件取ってくる。失敗しても投稿には関係ないので黙って諦める
  const matchedManholeId = selectedPhoto?.matchedManhole?.id;
  // 一覧（data.pokefuta.com の manholes.json）の蓋には、図鑑が口コミから集計した review_tips が載っている
  const missingParkingForForm = parseReviewTips(selectedPhoto?.matchedManhole)?.missing === 'parking';
  useEffect(() => {
    setPreviousTip(null);
    if (!matchedManholeId) return;
    let cancelled = false;
    fetch(`/api/image-upload?manhole_id=${matchedManholeId}&limit=100&offset=0`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled || !data?.success || !Array.isArray(data.images)) return;
        setPreviousTip(collectVisitComments(data.images)[0]?.text ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [matchedManholeId]);

  // 50m 以内に蓋が無かった写真を、近くの候補（300m 以内）から選んだ蓋の写真として受け付ける
  const pickNearbyManhole = (manhole: Manhole) => {
    if (!selectedPhoto || selectedPhoto.uploading) return;
    const photoId = selectedPhoto.id;
    setPhotos(prev => prev.map(p => p.id === photoId
      ? { ...p, photoStatus: 'valid', matchedManhole: manhole, nearbyPicked: true, error: undefined }
      : p));
    funnel.unblocked();
    trackNavClick('投稿:近くの候補から蓋を選ぶ');
    setVisitNote(buildAutoVisitNote(selectedPhoto.metadata, manhole));
  };

  // 写真の位置で見つかった蓋と、マンホール詳細の蓋が食い違ったとき、位置で見つかった方を選ぶ
  const chooseGpsManhole = (manhole: Manhole) => {
    if (!selectedPhoto || selectedPhoto.uploading) return;
    const photoId = selectedPhoto.id;
    setPhotos(prev => prev.map(p => p.id === photoId
      ? { ...p, photoStatus: 'valid', matchedManhole: manhole, error: undefined }
      : p));
    funnel.unblocked();
    trackNavClick('投稿:写真の位置の蓋を選ぶ');
    setVisitNote(buildAutoVisitNote(selectedPhoto.metadata, manhole));
  };

  // マンホール詳細の蓋の写真として、写真の位置情報を使わずに投稿する（古い位置情報が入った写真など）
  const postHintWithoutGps = () => {
    if (!selectedPhoto || selectedPhoto.uploading || !hintManhole) return;
    const photoId = selectedPhoto.id;
    setPhotos(prev => prev.map(p => p.id === photoId
      ? { ...p, photoStatus: 'valid_no_gps', matchedManhole: hintManhole, nearbyPicked: false, gpsIgnored: true, error: undefined }
      : p));
    funnel.unblocked();
    trackNavClick('投稿:位置情報を使わずこの蓋に投稿');
    setVisitNote(buildAutoVisitNote(withoutGps(selectedPhoto.metadata), hintManhole));
  };

  // 選んだ蓋を取り消して、写真の位置での判定（候補の一覧・どちらの蓋か）に戻す。投稿ボタンがまた
  // 押せなくなるので、計測も blocked に戻す（同じ写真で同じ理由なので、新しい詰まりとしては数えられない）
  const unpickNearbyManhole = () => {
    if (!selectedPhoto || selectedPhoto.uploading) return;
    if (!isValidCoordinates(selectedPhoto.metadata.latitude, selectedPhoto.metadata.longitude)) return;
    const photoId = selectedPhoto.id;
    const { blockReason, message, ...judged } = judgeByGps(
      selectedPhoto.metadata.latitude as number,
      selectedPhoto.metadata.longitude as number,
      selectedPhoto.metadata.datetime
    );
    const error = blockReason ? withErrorRef(message as string, blockGpsJudgement(blockReason)) : undefined;
    setPhotos(prev => prev.map(p => p.id === photoId
      ? { ...p, nearbyPicked: false, gpsIgnored: false, ...judged, error }
      : p));
    setVisitNote(buildAutoVisitNote(selectedPhoto.metadata, judged.matchedManhole));
  };

  // プレビューURLは差し替え時・アンマウント時に解放する
  const previewUrlToRevoke = selectedPhoto?.preview;
  useEffect(() => {
    if (!previewUrlToRevoke) return;
    return () => URL.revokeObjectURL(previewUrlToRevoke);
  }, [previewUrlToRevoke]);
  // 有効な写真（GPSあり・マンホール検出済み、またはマンホール詳細から来た位置情報なしの写真）が
  // 選ばれるまで投稿ボタンは無効（/design-manholes/new と同じ）
  const canSubmit = !!selectedPhoto &&
    (selectedPhoto.photoStatus === 'valid' || selectedPhoto.photoStatus === 'valid_no_gps') &&
    !selectedPhoto.uploaded && !selectedPhoto.uploading;

  // 登録が完了したら専用の完了画面へ（/design-manholes/new と同じUX）
  const allUploaded = photos.length > 0 && photos.every(p => p.uploaded);

  if (allUploaded) {
    const sharedPhoto = photos.find((photo) => photo.visitIsPublic && photo.uploadedImageId && photo.matchedManhole);
    return (
      <div className="min-h-content safe-area-body bg-[#F6EEDC] pb-nav-safe text-[#2A2A2A]">
        <main className="mx-auto max-w-read px-4 pb-8 pt-10 text-center">
          <CheckCircle className="mx-auto h-14 w-14 text-[#4C9A57]" />
          <h1 className="mt-4 text-xl font-bold">投稿ありがとうございます！</h1>
          <p className="mt-2 text-sm text-[#2A2A2A]/70">
            写真を訪問記録に登録しました。
          </p>
          {completedVisit?.giftStatus === 'published' && completedVisit.manholeId != null && (
            <p className="mt-2 text-sm font-bold text-[#4F3828]">
              <Link href={`/manhole/${completedVisit.manholeId}#gift-heading`} className="underline underline-offset-2">
                ポケふた詳細
              </Link>
              に「ギフトを配れます」を設定しました。
            </p>
          )}
          {completedVisit?.giftStatus === 'skipped' && (
            <p className="mt-2 text-sm text-amber-900">
              写真の投稿は完了しました。ギフトの公開設定は反映されなかったため、ポケふた詳細で確認してください。
            </p>
          )}
          {sharedPhoto?.matchedManhole && sharedPhoto.uploadedImageId && (
            <UploadTrip
              choices={[{ id: sharedPhoto.uploadedImageId, lid: sharedPhoto.matchedManhole.id,
                day: tripDay(sharedPhoto.visitShotAt), place: manholeDisplayName(sharedPhoto.matchedManhole) }]}
              shareText={photoShareText(manholeDisplayName(sharedPhoto.matchedManhole), [], filterPokemons(sharedPhoto.matchedManhole.pokemons))}
              surface="upload_complete"
            />
          )}
          {/*
            投稿時にひとことを書かなかった人（約87%）にだけ、もう一度だけ頼む。
            書き込み先はこの訪問のひとことなので、蓋の詳細のコメント欄に写真付きで並ぶ。
          */}
          {completedVisit && !visitComment.trim() && (
            <div className="mt-6 text-left">
              <NextVisitorTipForm
                visitId={completedVisit.visitId}
                manholeId={completedVisit.manholeId}
                surface="upload_complete"
                title={
                  completedVisit.missingParking
                    ? `${MISSING_PARKING_MESSAGE}。次に来る人へ、ひとことどうですか？`
                    : '次に来る人へ、ひとことどうですか？'
                }
                highlightSuggestion={completedVisit.missingParking ? PARKING_SUGGESTION : undefined}
                description={
                  sharedPhoto
                    ? '蓋のページのコメント欄に、あなたの写真と一緒に並びます'
                    : 'この記録は非公開なので、あなただけが見られます'
                }
              />
            </div>
          )}
          <div className="mt-6 flex justify-center gap-3">
            <Link
              href="/visits"
              onClick={() => trackNavClick('投稿完了:訪問記録を見る')}
              className="rounded-lg bg-[#7B63A8] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#6A5299]"
            >
              訪問記録を見る
            </Link>
            <button
              type="button"
              onClick={() => {
                trackNavClick('投稿完了:続けて投稿する');
                window.location.reload();
              }}
              className="rounded-lg border border-[#7B63A8] px-5 py-2.5 text-sm font-bold text-[#7B63A8] transition hover:bg-[#7B63A8]/10"
            >
              続けて投稿する
            </button>
          </div>
          <DesignManholeAfterUploadLink surface="upload_complete" className="mt-5" />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-content safe-area-body bg-[#F6EEDC] pb-nav-safe text-[#2A2A2A]">
      {/* ✅ アラートバナー */}
      {alerts.length > 0 && (
        <div className="fixed left-0 right-0 top-[calc(env(safe-area-inset-top)+4.5rem)] z-[60] space-y-2 px-4 pb-4">
          {alerts.map(alert => (
            <div
              key={alert.id}
              role={alert.type === 'success' ? 'status' : 'alert'}
              aria-live={alert.type === 'success' ? 'polite' : 'assertive'}
              aria-atomic="true"
              className={`flex items-center justify-between gap-2 rounded-lg border p-3 text-sm ${
                alert.type === 'error'
                  ? 'border-[#B5483C]/40 bg-[#FBEAE8] text-[#B5483C]'
                  : alert.type === 'success'
                  ? 'border-[#4C9A57]/40 bg-[#EAF4EC] text-[#3C7A46]'
                  : 'border-[#B07818]/40 bg-[#FAF0DC] text-[#8A5E10]'
              }`}
            >
              <div className="flex items-center gap-2">
                {alert.type === 'error' && <AlertCircle className="w-5 h-5" />}
                {alert.type === 'success' && <CheckCircle className="w-5 h-5" />}
                {alert.type === 'warning' && <AlertCircle className="w-5 h-5" />}
                <span>{alert.message}</span>
              </div>
              <button
                onClick={() => removeAlert(alert.id)}
                className="hover:opacity-70"
                aria-label="アラートを閉じる"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}


      <main className="mx-auto max-w-read px-4 pb-8 pt-5 sm:pt-8">
        <SubmissionTypeSwitcher
          current="pokefuta"
          designSubmissionSuspended={DESIGN_MANHOLE_SUBMISSION_SUSPENDED}
        />
        {/* Hint Manhole Card */}
        {hintManhole && (
          <section className="mt-4 flex items-start gap-3 rounded-lg border border-[#7B63A8]/20 bg-white/70 p-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-sm font-bold">
                <MapPin className="h-4 w-4 flex-shrink-0 text-[#7B63A8]" />
                撮影対象マンホール
              </div>
              <p className="mt-1 text-sm">
                {hintManhole.name}（{hintManhole.prefecture} {hintManhole.city}）
              </p>
              {/* 位置情報なしの写真は蓋の確認ができないので、絵柄で見比べてもらう */}
              {hintLidCover && (
                <p className="mt-1 text-xs font-bold text-[#7B63A8]">
                  右の絵柄と、投稿する写真の蓋が同じか確かめてください
                </p>
              )}
            </div>
            {hintLidCover && (
              <span className="h-20 w-20 shrink-0 overflow-hidden rounded-full border-2 border-[#7B63A8]/30 bg-[#7B63A8]/10">
                <StampPhoto src={hintLidCover.thumbnail_url} aiTags={hintLidCover.lid_crop} />
              </span>
            )}
          </section>
        )}

        {/* 写真 */}
        <section className="mt-6">
          <h2 className="flex items-center gap-1.5 text-sm font-bold">
            <Camera className="h-4 w-4 text-[#7B63A8]" />
            {isAndroid && !hintManholeId ? '蓋の前にいるなら、その場で撮影' : <>写真 <span className="text-[#B5483C]">*</span></>}
          </h2>
          {/* 詳細から来たときは位置情報が無くても合わなくてもその蓋に投稿できるので、条件を書かない */}
          {!hintManhole && (
            <p className="mt-1 text-xs text-[#2A2A2A]/60">
              位置情報付きの写真（蓋から50m以内）で、訪問記録として図鑑に載ります
            </p>
          )}
          {/* 「その場で撮影する」ボタンは、Android 以外では蓋が決まっている（詳細から来た）ときだけ出す。
              iPhone の Safari はページから起動したカメラの写真に位置情報を付けず、
              GA4（2026-08-11〜11-03）で iOS のカメラ経由は 143 回中 137 回が invalid_gps で止まっていた
              （撮ってある写真は 14%）。詳細から来ていれば位置情報なしでも valid_no_gps で通るので、
              そのときは残す（11/4〜11/13 の iOS カメラ経由で投稿まで届いたのはほぼこちら）。
              PC では capture が効かずファイル選択になるだけ。
              Android は下の枠のタップがそのままカメラ（撮ってある写真は位置情報が外れる） */}
          {!isAndroid && hintManholeId && !selectedPhoto && !isUploading && (
            <button
              type="button"
              onClick={captureFromCamera}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#7B63A8] px-4 py-3.5 text-sm font-bold text-white transition hover:bg-[#6A5299]"
            >
              <Camera className="h-5 w-5" />
              その場で撮影する
            </button>
          )}
          {/* 詳細から来た Android: 撮ってある写真の方を先に、目立つ形で出す（カメラの枠より上） */}
          {isAndroid && hintManholeId && !isUploading && (
            <button
              type="button"
              onClick={openPhotoPicker}
              className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#7B63A8] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#6A5299]"
            >
              <Upload className="h-4 w-4" />
              端末の写真から選ぶ
              <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-[#7B63A8]">ベータ</span>
            </button>
          )}
          <div
            {...getRootProps({
              onClick: () => {
                if (isAndroid && !isUploading) captureFromCamera();
              },
              onKeyDown: (event) => {
                if (!isAndroid || isUploading || event.repeat) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  captureFromCamera();
                }
              },
              'aria-label': isAndroid ? 'カメラでポケふたを撮影' : '投稿する写真を選択',
            })}
            className={`mt-2 cursor-pointer rounded-lg border-2 border-dashed p-6 text-center transition ${
              isDragActive
                ? 'border-[#7B63A8] bg-[#7B63A8]/10'
                : 'border-[#7B63A8]/30 bg-white/60 hover:bg-white'
            }`}
          >
            <input {...getInputProps()} />
            {selectedPhoto ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={selectedPhoto.preview}
                  alt="投稿する写真のプレビュー"
                  className="mx-auto max-h-64 rounded-lg object-contain"
                />
                <p className="mt-2 text-xs text-[#2A2A2A]/50">
                  {isAndroid ? 'タップして撮り直せます' : 'タップして写真を変更できます'}
                </p>
              </>
            ) : (
              <>
                {isAndroid ? (
                  <Camera className="mx-auto mb-2 h-10 w-10 text-[#7B63A8]/50" />
                ) : (
                  <Upload className={`mx-auto mb-1 h-6 w-6 ${isDragActive ? 'text-[#7B63A8]' : 'text-[#7B63A8]/50'}`} />
                )}
                <p className="text-sm font-bold text-[#2A2A2A]/70">
                  {isAndroid
                    ? 'タップしてカメラで撮影'
                    : isDragActive
                      ? '写真をドロップ！'
                      : '撮ってある写真を選ぶ'}
                </p>
                <p className="mt-1 text-xs text-[#2A2A2A]/50">
                  {isAndroid
                    ? hintManholeId
                      ? '撮ってある写真は上の「端末の写真から選ぶ」から'
                      : '撮ってある写真は、下の「撮ってある写真を投稿する」から'
                    : isIOS && !hintManholeId
                      ? 'カメラアプリで撮ってから選んでください（このページから撮ると位置情報が付きません）'
                      : 'JPEG・PNG・HEIC（PC はドラッグ&ドロップも可）'}
                </p>
              </>
            )}
          </div>
          {selectedPhoto && (
            <div className="mt-3 rounded-lg border border-[#7B63A8]/20 bg-white/70 p-3">
              <label className="flex items-center gap-2 text-sm font-bold">
                <input
                  type="checkbox"
                  checked={selectedPhoto.isLandscape}
                  disabled={selectedPhoto.uploading || selectedPhoto.uploaded}
                  aria-describedby="landscape-help"
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setPhotos(prev => prev.map(photo => photo.id === selectedPhoto.id
                      ? { ...photo, isLandscape: checked } : photo));
                  }}
                  className="h-4 w-4 accent-[#7B63A8]"
                />
                周辺の風景
              </label>
              <p id="landscape-help" className="mt-1 text-xs leading-relaxed text-[#2A2A2A]/70">
                ポケふたのある場所や、その周辺の景色はこちら。蓋が写っていなくても投稿できます。
                GPS位置情報付き・蓋から50m以内の写真が対象です。
              </p>
            </div>
          )}
          {!selectedPhoto?.isLandscape && (
            <p className="mt-2 text-xs text-[#2A2A2A]/60">
              できるだけ「真上から・マンホール全体（ふたの縁まで）が入る」写真だと、とても助かります。
            </p>
          )}

          {/* 写真ステータス（/design-manholes/new と同じ表示パターン） */}
          {loading && (
            <p className="mt-2 text-xs text-[#2A2A2A]/60">写真の位置情報を確認中...</p>
          )}
          {selectedPhoto && !loading && selectedPhoto.matchedManhole && (() => {
            const m = selectedPhoto.matchedManhole;
            const isHintMismatch = hintManhole && m.id !== hintManhole.id;
            const distanceM =
              isValidCoordinates(selectedPhoto.metadata.latitude, selectedPhoto.metadata.longitude) &&
              m.latitude != null && m.longitude != null
                ? Math.round(distanceToManholeKm(
                    selectedPhoto.metadata.latitude as number,
                    selectedPhoto.metadata.longitude as number,
                    { id: m.id, latitude: m.latitude, longitude: m.longitude },
                    selectedPhoto.metadata.datetime
                  ) * 1000)
                : null;
            if (selectedPhoto.photoStatus === 'valid_no_gps') {
              const awayText = distanceM == null ? null
                : distanceM >= 1000 ? `約${Math.round(distanceM / 100) / 10}km` : `約${distanceM}m`;
              return (
                <div className="mt-2 rounded-lg border border-[#B07818]/30 bg-[#FAF0DC] p-3 text-xs leading-relaxed text-[#5C4410]">
                  <p className="font-bold">{m.name}（{m.city}）の写真として投稿します</p>
                  <p className="mt-1">
                    {selectedPhoto.gpsIgnored && awayText
                      ? `撮った場所がこの蓋から${awayText}離れているので、運営が写真で確かめます。`
                      : '写真に位置情報が無いので、運営が写真で確かめます。'}
                  </p>
                  {/* 50m 以内の別の蓋と二択にしたときだけ戻れるようにする（それ以外は戻っても同じ判定になる） */}
                  {selectedPhoto.gpsIgnored && selectedPhoto.gpsNearestManhole && (
                    <button
                      type="button"
                      onClick={unpickNearbyManhole}
                      disabled={selectedPhoto.uploading}
                      className="mt-2 min-h-[44px] rounded-lg border border-[#B07818]/40 bg-white px-3 text-xs font-bold text-[#5C4410] hover:bg-[#FFF8EA] disabled:opacity-50"
                    >
                      蓋を選び直す
                    </button>
                  )}
                </div>
              );
            }
            if (selectedPhoto.nearbyPicked && hintManhole && m.id === hintManhole.id && !selectedPhoto.nearbyCandidates?.length) {
              // マンホール詳細の蓋が 50〜300m にあり、選ばせずに受け付けた
              return (
                <div className="mt-2 rounded-lg border border-[#B07818]/30 bg-[#FAF0DC] p-3 text-xs leading-relaxed text-[#5C4410]">
                  <p className="font-bold">{m.name}（{m.city}）の写真として投稿します</p>
                  <p className="mt-1">撮った場所がこの蓋から{distanceM != null ? `約${distanceM}m` : '少し'}離れています。</p>
                </div>
              );
            }
            if (selectedPhoto.nearbyPicked || (selectedPhoto.gpsNearestManhole && hintManhole && m.id !== hintManhole.id)) {
              return (
                <div className="mt-2 rounded-lg border border-[#B07818]/30 bg-[#FAF0DC] p-3 text-xs leading-relaxed text-[#5C4410]">
                  <p className="font-bold">
                    選んだ蓋の写真として投稿します：{m.name}（{m.city}{distanceM != null ? `・約${distanceM}m` : ''}）
                  </p>
                  <p className="mt-1">
                    {selectedPhoto.nearbyPicked
                      ? '撮った場所から少し離れています。違う蓋なら選び直してください。'
                      : '開いていたページの蓋とは別の蓋です。違う蓋なら選び直してください。'}
                  </p>
                  <button
                    type="button"
                    onClick={unpickNearbyManhole}
                    disabled={selectedPhoto.uploading}
                    className="mt-2 min-h-[44px] rounded-lg border border-[#B07818]/40 bg-white px-3 text-xs font-bold text-[#5C4410] hover:bg-[#FFF8EA] disabled:opacity-50"
                  >
                    蓋を選び直す
                  </button>
                </div>
              );
            }
            return (
              <div className="mt-2 text-xs">
                <p className={isHintMismatch ? 'text-[#8A5E10]' : 'text-[#4C9A57]'}>
                  {isHintMismatch ? '別のマンホールが検出されました' : 'マンホールを検出しました'}:
                  {' '}{m.name}（{m.city}{distanceM != null ? `・約${distanceM}m` : ''}）
                </p>
                {/* 50m 以内は位置だけで自動で決まるので、ポケふたの前で撮ったデザインマンホールも
                    このポケふたの訪問として入ってしまう。別の蓋ならこちらへ */}
                {!DESIGN_MANHOLE_SUBMISSION_SUSPENDED && (
                  <Link
                    href="/design-manholes/new"
                    onClick={() => trackSubmissionEntry({ submission_kind: 'design', surface: 'upload_matched_manhole' })}
                    className="mt-1 inline-block font-bold text-[#2A2A2A]/70 underline hover:opacity-80"
                  >
                    写っているのがポケふたではない別のマンホールなら → デザインマンホール投稿へ
                  </Link>
                )}
              </div>
            );
          })()}
          {selectedPhoto && !loading && selectedPhoto.error && (
            <div className="mt-2 text-xs text-[#B5483C]">
              <p>{selectedPhoto.error}</p>
              {selectedPhoto.photoStatus === 'hint_gps_mismatch' && selectedPhoto.gpsNearestManhole && hintManhole && (
                <div className="mt-2 flex flex-col gap-2 text-[#2A2A2A]">
                  <button
                    type="button"
                    onClick={postHintWithoutGps}
                    className="min-h-[44px] rounded-lg border border-[#7B63A8]/30 bg-white px-3 py-2 text-left text-sm hover:bg-[#7B63A8]/5"
                  >
                    <span className="block font-bold">開いていた蓋：{manholeHeadingPlace(hintManhole)}</span>
                    <span className="block text-xs text-[#2A2A2A]/60">写真の位置情報は使わず、運営が写真を目で確かめます</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => chooseGpsManhole(selectedPhoto.gpsNearestManhole!)}
                    className="min-h-[44px] rounded-lg border border-[#7B63A8]/30 bg-white px-3 py-2 text-left text-sm hover:bg-[#7B63A8]/5"
                  >
                    <span className="block font-bold">写真の位置の蓋：{manholeHeadingPlace(selectedPhoto.gpsNearestManhole)}</span>
                    <span className="block text-xs text-[#2A2A2A]/60">{selectedPhoto.gpsNearestManhole.prefecture}・写真の位置から50m以内</span>
                  </button>
                </div>
              )}
              {selectedPhoto.photoStatus === 'no_nearby_manhole' && !!selectedPhoto.nearbyCandidates?.length && (
                <ul className="mt-2 divide-y divide-[#7B63A8]/10 overflow-hidden rounded-lg border border-[#7B63A8]/20 bg-white text-[#2A2A2A]">
                  {selectedPhoto.nearbyCandidates.map(({ manhole: m, distanceM }) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => pickNearbyManhole(m)}
                        className="flex min-h-[44px] w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-[#7B63A8]/5"
                      >
                        <span className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[#7B63A8]/10">
                          {lidCovers[String(m.id)] && (
                            <StampPhoto
                              src={lidCovers[String(m.id)]!.thumbnail_url}
                              aiTags={lidCovers[String(m.id)]!.lid_crop}
                            />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-bold">{manholeHeadingPlace(m)}</span>
                          <span className="block text-xs text-[#2A2A2A]/60">
                            {m.prefecture}{pokemonText(m.pokemons) ? `・${pokemonText(m.pokemons)}` : ''}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs font-bold text-[#2A2A2A]/60">約{distanceM}m</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {selectedPhoto.photoStatus === 'no_nearby_manhole' &&
                (DESIGN_MANHOLE_SUBMISSION_SUSPENDED ? (
                  <p className="mt-1 text-[#2A2A2A]/50">
                    デザインマンホール（公式サイトに載っていない新しいポケふたを含む）の投稿は現在一時停止中です。
                  </p>
                ) : (
                  // 新しいポケふたを撮った人はほぼ必ずここに来る（公式に無いので近くの蓋が見つからない）。
                  // 「ポケふた以外なら」だけだと自分は違うと読めるか、ふつうのデザインふたとして投稿されていた
                  <div className="mt-1 flex flex-col items-start gap-1">
                    <Link
                      href="/design-manholes/new?kind=pokefuta"
                      onClick={() => trackSubmissionEntry({ submission_kind: 'design', surface: 'upload_no_nearby_manhole' })}
                      className="font-bold underline hover:opacity-80"
                    >
                      公式サイトに載っていない新しいポケふたなら → こちらから投稿
                    </Link>
                    <Link
                      href="/design-manholes/new"
                      onClick={() => trackSubmissionEntry({ submission_kind: 'design', surface: 'upload_no_nearby_manhole' })}
                      className="font-bold underline hover:opacity-80"
                    >
                      ポケふた以外のマンホールなら → デザインマンホール投稿へ
                    </Link>
                  </div>
                ))}
            </div>
          )}
        </section>

        {/* 写真を選んで通ったら出さない（下の入力欄との間に挟まって画面が伸びる）。
            通らなかったときは残す。Android で位置情報の無い写真を撮ると、エラー文が
            この蓋選びへ案内し、選ぶと ?manhole_id= に切り替わってその写真を受け付ける */}
        {(!selectedPhoto || !!selectedPhoto.error) && (
          <>
        {/* Android の撮ってある写真: ブラウザで選ぶと位置情報が消えるので、先に蓋を選んでもらい
            その蓋の投稿画面（?manhole_id=）へ切り替える。位置情報なしで受け付けるのはそこだけ。
            iPhone などでも、位置情報の無い写真を選んだら同じ蓋選びを出す（選ぶと写真ごと受け付け直す） */}
        {!hintManholeId && (isAndroid || selectedPhoto?.photoStatus === 'invalid_gps') && (
          <section className="mt-6 rounded-lg border-2 border-[#7B63A8]/40 bg-white p-4">
            <h2 className="flex items-center gap-1.5 text-sm font-bold">
              <Upload className="h-4 w-4 text-[#7B63A8]" />
              {isAndroid ? '撮ってある写真を投稿する' : 'どのポケふたの写真か選ぶ'}
              <span className="rounded-full bg-[#7B63A8] px-1.5 py-0.5 text-[10px] font-extrabold text-white">ベータ</span>
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#2A2A2A]/70">
              どのポケふたの写真かを選ぶと、位置情報が無い写真も投稿できます。
            </p>
            <label className="relative mt-3 block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#2A2A2A]/40" />
              <input
                value={pickerQuery}
                onChange={(event) => setPickerQuery(event.target.value)}
                aria-label="地域名・ポケモン名でポケふたを探す"
                placeholder="地域名・ポケモン名で探す"
                className="min-h-[44px] w-full rounded-lg border border-[#7B63A8]/30 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-[#7B63A8]"
              />
            </label>
            {pickerQuery.trim() && (() => {
              const hits = pickerHits;
              if (hits.length === 0) {
                return <p className="mt-2 text-xs text-[#2A2A2A]/60">見つかりませんでした。別の地域名・ポケモン名で探してください。</p>;
              }
              return (
                <ul className="mt-2 max-h-72 divide-y divide-[#7B63A8]/10 overflow-y-auto rounded-lg border border-[#7B63A8]/15">
                  {pickerShown.map(m => (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => {
                          trackNavClick(isAndroid ? '投稿:Androidの写真の蓋を選ぶ' : '投稿:位置情報なしの写真の蓋を選ぶ');
                          router.replace(`/upload?manhole_id=${m.id}`);
                        }}
                        className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-[#7B63A8]/5"
                      >
                        <span className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[#7B63A8]/10">
                          {lidCovers[String(m.id)] && (
                            <StampPhoto
                              src={lidCovers[String(m.id)]!.thumbnail_url}
                              aiTags={lidCovers[String(m.id)]!.lid_crop}
                            />
                          )}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-bold">{manholeHeadingPlace(m)}</span>
                          <span className="block text-xs text-[#2A2A2A]/60">
                            {m.prefecture}{pokemonText(m.pokemons) ? `・${pokemonText(m.pokemons)}` : ''}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              );
            })()}
            {pickerHits.length > 30 && (
              <p className="mt-1 text-xs text-[#2A2A2A]/50">30枚まで出しています。地域名を足して絞り込んでください。</p>
            )}
          </section>
        )}

        <section aria-labelledby="upload-gift-heading" className="mt-3 rounded-xl border border-[#C9822B]/30 bg-[#FFF6E3] p-4">
          <h2 id="upload-gift-heading" className="text-sm font-extrabold text-[#8A5A12]">
            Pokémon GOのギフトを配れる方へ
          </h2>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-[#2A2A2A]">
            <li>
              <Link href="/profile" className="font-bold text-[#8A5A12] underline underline-offset-2">プロフィール</Link>
              でトレーナーコードを入力し、「フレンド募集中」の公開設定をオンにして保存します。
              交換の希望があれば「ひとこと」に書けます。
            </li>
            <li>
              写真を公開で投稿するときに<strong>「ギフトを配れます」</strong>にチェックします。
              投稿後もポケふた詳細の「このポケふたのギフト」欄で設定できます。
            </li>
          </ol>
          <p className="mt-2 text-xs leading-relaxed text-[#2A2A2A]/75">「配れます」は撮影から10日以内の記録に設定できます。</p>
        </section>

        {/* 撮ってある写真をまとめて投稿する入口。Android のスマホはブラウザで選ぶと GPS が消えるので、
            まとめて投稿は PC から、と伝えて写真の移し方へ案内する */}
        {isAndroid ? (
          <p className="mt-3 text-sm leading-relaxed text-[#2A2A2A]/75">
            撮ってある写真のまとめて投稿は PC からできます。{' '}
            <Link
              href="/help/android-photos"
              onClick={() => trackNavClick('投稿:Androidの写真をPCへ')}
              className="font-bold text-[#7B63A8] underline hover:opacity-80"
            >
              Android の写真を PC に移す方法
            </Link>
          </p>
        ) : (
          <p className="mt-3 text-sm">
            <Link
              href="/upload/bulk"
              onClick={() => trackNavClick('投稿:まとめて投稿へ')}
              className="font-bold text-[#7B63A8] underline hover:opacity-80"
            >
              旅行の写真をまとめて投稿する（PC・iPhone）
            </Link>
            <span className="ml-2 rounded-full bg-[#7B63A8] px-1.5 py-0.5 align-middle text-[10px] font-extrabold text-white">ベータ</span>
          </p>
        )}
          </>
        )}

        {/* コメント・公開設定・個人メモ。写真を選ぶまでは出さない（送信もできないので、画面を短く保つ） */}
        {selectedPhoto && (
        <section className="mt-6">
            <div className="space-y-4">
              <div>
                {/*
                  以前は「感想を書こう！例: ピカチュウのデザインがかわいい！」だったが、
                  実際に書かれていたのは大半が現地の案内（場所・駐車場）で、読む側に役立つのも
                  そちらだった。見出し・例文・候補を案内寄りにそろえている。
                */}
                <label htmlFor="up-comment" className="text-sm font-bold">
                  次に来る人へひとこと <span className="text-xs font-normal text-[#2A2A2A]/50">（任意）</span>
                </label>
                <p className="mt-0.5 text-xs text-[#2A2A2A]/60">
                  公開設定がONの場合、蓋のページのコメント欄に写真と一緒に並びます
                </p>
                {missingParkingForForm && (
                  <p className="mt-1.5 rounded-md bg-[#fff4dc] px-2.5 py-1.5 text-xs font-bold text-[#8a5a00]">
                    {MISSING_PARKING_MESSAGE}。分かれば教えてください
                  </p>
                )}
                {previousTip && (
                  <p className="mt-1.5 rounded-md bg-white/70 px-2.5 py-1.5 text-xs text-[#2A2A2A]/70">
                    <span className="font-bold">前に来た人は: </span>
                    <span className="line-clamp-2">{previousTip}</span>
                  </p>
                )}
                <textarea
                  id="up-comment"
                  className="mt-1.5 w-full rounded-lg border border-[#7B63A8]/20 bg-white px-3 py-2.5 text-sm focus:border-[#7B63A8] focus:outline-none"
                  placeholder="見つけた場所・駐車場・行き方など"
                  rows={3}
                  value={visitComment}
                  onChange={(e) => setVisitComment(e.target.value)}
                  maxLength={VISIT_COMMENT_MAX_LENGTH}
                />
                <div className="mt-1.5">
                  <SuggestionChips
                    value={visitComment}
                    highlight={missingParkingForForm ? PARKING_SUGGESTION : undefined}
                    onPick={(next) => {
                      setVisitComment(next.slice(0, VISIT_COMMENT_MAX_LENGTH));
                      setUsedTipSuggestion(true);
                    }}
                  />
                </div>
                <p className="mt-1 text-right text-xs text-[#2A2A2A]/50">
                  {visitComment.length}/{VISIT_COMMENT_MAX_LENGTH}文字
                </p>
              </div>

              {/* 公開設定 */}
              <div
                className={`rounded-lg border p-3 ${
                  isPublic ? 'border-[#7B63A8]/15 bg-white/70' : 'border-amber-300 bg-amber-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold">公開設定</h3>
                    <p className="mt-0.5 text-xs text-[#2A2A2A]/60">
                      {isPublic ? '他のユーザーも閲覧できます' : '自分だけが閲覧できます'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={photos.some((photo) => photo.uploading)}
                    onClick={() => {
                      const newValue = !isPublic;
                      setIsPublic(newValue);
                      writeSessionIsPublic(newValue);
                    }}
                    className={`relative inline-flex h-8 w-14 items-center rounded-full transition-colors ${
                      isPublic ? 'bg-[#7B63A8]' : 'bg-[#2A2A2A]/25'
                    }`}
                    aria-label="公開設定を切り替える"
                  >
                    <span
                      className={`inline-block h-6 w-6 transform rounded-full bg-white transition-transform ${
                        isPublic ? 'translate-x-7' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
                {!isPublic && (
                  <div className="mt-3 rounded-md bg-amber-100/70 p-2.5 text-xs text-amber-900">
                    <p className="font-bold">⚠️ 非公開にすると…</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      <li>トップページや写真館の「最新の投稿」に掲載されません</li>
                      <li>他のユーザーはこの写真・コメントを見られません</li>
                    </ul>
                  </div>
                )}
              </div>

              {giftPreferenceKey && (
                <div className="rounded-lg border border-[#7B63A8]/15 bg-white/70 p-3">
                  <label className="flex items-center gap-2.5 text-sm font-bold">
                    <input
                      type="checkbox"
                      checked={isPublic && giftDateEligible && offerGift}
                      disabled={!isPublic || !giftDateEligible || selectedPhoto?.uploading}
                      aria-describedby="upload-gift-preference"
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setOfferGift(checked);
                        try {
                          localStorage.setItem(giftPreferenceKey, String(checked));
                        } catch {
                          // 保存できない環境でも、この投稿には反映する。
                        }
                      }}
                      className="h-4 w-4 shrink-0 accent-[#7B63A8]"
                    />
                    Pokémon GOでこのポケふたのギフトを配れます
                  </label>
                  <p id="upload-gift-preference" className="mt-1 text-xs leading-relaxed text-[#2A2A2A]/75">
                    {!isPublic ? '訪問記録を公開にすると選べます。'
                      : !giftDateEligible ? '撮影から10日以内の記録で選べます。'
                        : 'トレーナーコードがポケふた詳細に表示されます。この選択は同じブラウザで次回も引き継ぎます。'}
                  </p>
                </div>
              )}

              {/* 使う人が少ないので畳んでおく */}
              <details open={visitNote.length > 0}>
                <summary className="cursor-pointer text-sm font-bold">
                  個人メモ <span className="text-xs font-normal text-[#2A2A2A]/50">（任意・非公開）</span>
                </summary>
                <p className="mt-0.5 text-xs text-[#2A2A2A]/60">
                  カメラ情報など、自分だけが見るメモです（公開設定に関わらず非公開）
                </p>
                <textarea
                  id="up-note"
                  aria-label="個人メモ"
                  className="mt-1.5 w-full rounded-lg border border-[#7B63A8]/20 bg-white px-3 py-2.5 text-sm focus:border-[#7B63A8] focus:outline-none"
                  placeholder="例: カメラ: iPhone 15 Pro&#10;レンズ: 広角&#10;撮影日時: 2025/10/20 15:30"
                  rows={4}
                  value={visitNote}
                  onChange={(e) => setVisitNote(e.target.value)}
                  maxLength={1000}
                />
                <p className="mt-1 text-right text-xs text-[#2A2A2A]/50">
                  {visitNote.length}/1000文字
                </p>
              </details>
            </div>

            {/* 送信 */}
            <div className="mt-6">
              <button
                onClick={handleSubmit}
                className="w-full rounded-lg bg-[#7B63A8] py-3 text-sm font-bold text-white transition hover:bg-[#6A5299] disabled:cursor-not-allowed disabled:opacity-40"
                disabled={!canSubmit}
              >
                {selectedPhoto?.uploading
                  ? '投稿中...'
                  : selectedPhoto?.photoStatus === 'valid_no_gps'
                    ? isPublic ? 'この蓋の写真として投稿' : 'この蓋の写真として非公開で投稿'
                    : isPublic ? 'この写真を投稿する' : 'この写真を非公開で投稿する'}
              </button>
              {isPublic ? (
                <p className="mt-2 text-center text-xs text-[#2A2A2A]/50">
                  公開設定がONの写真・コメントはすぐに公開されます。
                </p>
              ) : (
                <p className="mt-2 text-center text-xs font-bold text-amber-700">
                  ⚠️ 非公開のまま投稿します。写真館には掲載されません。
                </p>
              )}
            </div>
        </section>
        )}

        {/* 撮影のコツ */}
        <details className="mt-4 rounded-lg border border-[#7B63A8]/15 bg-white/70 p-3">
          <summary className="cursor-pointer text-sm font-bold">撮り方のコツと投稿のルール</summary>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-[#4C9A57]/30 bg-[#4C9A57]/5 p-2">
              <div className="mb-1 flex items-center gap-1 text-xs font-bold text-[#4C9A57]">
                <CheckCircle className="w-3 h-3" />
                <span>OK</span>
              </div>
              <ul className="space-y-1 text-xs text-[#2A2A2A]/70">
                <li>・マンホール全体が入っている</li>
                <li>・真上に近い角度で撮れている</li>
                <li>・絵柄や文字がはっきり見える</li>
              </ul>
            </div>

            <div className="rounded-lg border border-[#B5483C]/30 bg-[#B5483C]/5 p-2">
              <div className="mb-1 flex items-center gap-1 text-xs font-bold text-[#B5483C]">
                <AlertCircle className="w-3 h-3" />
                <span>NG</span>
              </div>
              <ul className="space-y-1 text-xs text-[#2A2A2A]/70">
                <li>・斜めすぎて歪んでいる</li>
                <li>・反射/影で見えにくい</li>
                <li>・暗い/ブレている</li>
              </ul>
            </div>
          </div>

          <p className="mt-2 text-xs text-[#2A2A2A]/60">
            📍 <strong>GPS位置情報は必須です。</strong> 写真の位置情報を有効にしてアップロードしてください。マンホール位置から50m以内の写真のみ登録できます。
            マンホールの詳細ページから投稿するときは、位置情報が無い写真も投稿できます。
          </p>

          <div className="mt-3 space-y-1 text-xs text-[#2A2A2A]/60">
            <p>過去に撮った写真も登録できます。ただしトップページは日付順に並ぶため、昔の日付で登録すると下の方に表示されます。</p>
            <p>同じポケふたに複数の写真を登録できます（別角度・別日・アップなど）。あとから追加登録もOKです。</p>
            <p>いい写真が撮れたら、ぜひ新規投稿して図鑑を盛り上げてください。</p>
          </div>
        </details>
      </main>

    </div>
  );
}

export default function UploadPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-content bg-[#F6EEDC] flex items-center justify-center">
          <span className="text-sm text-[#7B63A8]">読み込み中...</span>
        </div>
      }
    >
      <UploadPageInner />
    </Suspense>
  );
}
